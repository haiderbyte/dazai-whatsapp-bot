/**
 * ملف: src/lib/lid-resolver.js
 * الوظيفة: تحويل معرّفات @lid (التي صارت هي المعرّف الأساسي في واتساب/Baileys 7)
 *         إلى أرقام الهاتف (PN: 9677...@s.whatsapp.net) عبر خريطة Baileys
 *         sock.signalRepository.lidMapping، مع ذاكرة مؤقتة (cache) حتى لا نكرر
 *         الاستعلام. الفكرة: واتساب يترجم الإشارة إلى اسم فقط عندما يكون المعرّف
 *         في mentionedJid هو رقم الهاتف الموجود في نص الرسالة (@رقم)، و@lid
 *         يظهر كرقم خام. أي فشل في التحويل يرجع null فنكمل بمعرّف LID الأصلي.
 */
import { jidUser } from './text.js';

const LID_RE = /@(lid|hosted\.lid)$/i;
const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000; // 6 ساعات
/** lid (بحروف صغيرة) → { pn, expiresAt } */
const cache = new Map();

/** يطبّع ناتج getPNForLID (قد يكون '9677...:0@s.whatsapp.net') إلى jid رقم هاتف */
export function normalizePnJid(value) {
  if (!value) return null;
  const raw =
    typeof value === 'object'
      ? value.pn || value.jid || value.phoneNumber || value.phone || ''
      : value;
  const s = String(raw || '').trim();
  if (!s) return null;
  const user = jidUser(s);
  if (!/^\d{6,16}$/.test(user)) return null;
  return `${user}@s.whatsapp.net`;
}

/** هل هذا المعرّف @lid؟ */
export function isLidJid(jid) {
  return LID_RE.test(String(jid || ''));
}

/** يفرّغ الذاكرة المؤقتة (للاختبارات) */
export function clearLidCache() {
  cache.clear();
}

/** عدد المدخلات المحفوظة في الذاكرة المؤقتة (للاختبارات) */
export function lidCacheSize() {
  return cache.size;
}

/**
 * يحوّل قائمة @lid إلى أرقام هواتف.
 * @param {string[]} lids معرّفات @lid
 * @param {object} sock اتصال Baileys (فيه signalRepository.lidMapping)
 * @param {{ now?: () => number, ttlMs?: number, batch?: boolean }} opts
 * @returns {Promise<Map<string, string>>} lid → pn jid (للمعبّأة فقط)
 */
export async function resolveLidsToPns(lids = [], sock = null, opts = {}) {
  const { now = Date.now, ttlMs = DEFAULT_TTL_MS, batch = true } = opts;
  const result = new Map();
  const missing = [];
  const seen = new Set();
  const t = Number(now()) || Date.now();
  for (const raw of lids) {
    const lid = String(raw || '').trim();
    if (!lid || !LID_RE.test(lid)) continue;
    const key = lid.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const hit = cache.get(key);
    if (hit && hit.expiresAt > t && hit.pn) {
      result.set(lid, hit.pn);
      continue;
    }
    missing.push(lid);
  }
  if (!missing.length) return result;

  const mapping = sock?.signalRepository?.lidMapping;
  if (!mapping) return result;

  const store = (lidRaw, pnRaw) => {
    const pn = normalizePnJid(pnRaw);
    if (!pn) return;
    const lid = String(lidRaw || '').trim();
    if (!lid) return;
    cache.set(lid.toLowerCase(), { pn, expiresAt: t + ttlMs });
  };

  // دفعة واحدة إن توفرت getPNsForLIDs (أسرع للمجموعات الكبيرة)
  if (batch && typeof mapping.getPNsForLIDs === 'function') {
    try {
      const pairs = await mapping.getPNsForLIDs(missing);
      if (Array.isArray(pairs)) {
        const byUser = new Map();
        for (const pair of pairs) {
          const lid = pair?.lid || pair?.lidJid || '';
          const pn = pair?.pn || pair?.pnJid || '';
          if (!lid || !pn) continue;
          store(lid, pn);
          byUser.set(jidUser(lid), normalizePnJid(pn));
        }
        for (const lid of missing) {
          const pn = byUser.get(jidUser(lid));
          if (pn) result.set(lid, pn);
        }
      }
    } catch {
      // نكمل بالفردي
    }
  }

  // الفردي: getPNForLID لكل lid لم يُحل بعد
  if (typeof mapping.getPNForLID === 'function') {
    for (const lid of missing) {
      if (result.has(lid)) continue;
      try {
        const pnRaw = await mapping.getPNForLID(lid);
        const pn = normalizePnJid(pnRaw);
        if (pn) {
          store(lid, pn);
          result.set(lid, pn);
        }
      } catch {
        // نتركه LID أصلي
      }
    }
  }
  return result;
}

/** يحوّل معرّف @lid واحد — يستخدم الذاكرة المؤقتة والدفعة نفسها */
export async function resolveLidToPn(lid, sock = null, opts = {}) {
  const map = await resolveLidsToPns([lid], sock, opts);
  return map.get(String(lid || '').trim()) || null;
}

/** يحفظ تحويلًا جاهزًا في الذاكرة المؤقتة (مثلًا من participant.phoneNumber) */
export function rememberLidMapping(lid, pn, { now = Date.now, ttlMs = DEFAULT_TTL_MS } = {}) {
  const lidKey = String(lid || '').trim().toLowerCase();
  const normalized = normalizePnJid(pn);
  if (!lidKey || !normalized || !LID_RE.test(lidKey)) return false;
  cache.set(lidKey, { pn: normalized, expiresAt: Number(now()) + ttlMs });
  return true;
}
