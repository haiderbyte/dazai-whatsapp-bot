/**
 * ملف: src/lib/permissions.js
 * الوظيفة: فحوص الصلاحيات: المالك، مشرفو المجموعة، ومشرفو البوت.
 *
 * قاعدة مهمة: أوامر إدارة المجموعة للمالك فقط افتراضيًا (ownerOnlyGroupAdmin)
 * ويمكن للمالك فتحها للمشرفين من أمر «.اعدادات».
 *
 * كشف المالك متسامح مع كل صيغ الرقم المعتادة:
 *   +967778668253 | 967778668253 | 00967778668253 | ٠٠٩٦٧٧٧٨٦٦٨٢٥٣ (أرقام عربية)
 * ويتعامل مع JID فيه لاحقة جهاز (967778668253:12@s.whatsapp.net) ومع حسابات
 * واتساب متعدد الأجهزة التي تستخدم LID أحيانًا (يكفي أن يطابق أحد المعرّفات).
 */

import { jidUser, normalizeDigits } from './text.js';

/** يوحّد أي رقم إلى أرقام لاتينية بلا + ولا 00 ولا أصفار بادئة */
export function canonicalPhone(value) {
  if (value === null || value === undefined) return '';
  let s = String(value).trim();
  if (!s) return '';
  // نزيل لاحقة JID وأي «:جهاز» قبل قراءة الأرقام
  const at = s.indexOf('@');
  if (at > 0) s = s.slice(0, at);
  const colon = s.indexOf(':');
  if (colon > 0) s = s.slice(0, colon);
  s = normalizeDigits(s).replace(/[^\d]/g, '');
  if (!s) return '';
  if (s.startsWith('00')) s = s.slice(2);
  s = s.replace(/^0+/, '');
  return s;
}

/** هل المعرّف من نوع LID (معرّف داخلي في واتساب متعدد الأجهزة)؟ */
export function isLidJid(jid) {
  return /@lid$/i.test(String(jid ?? ''));
}

/** هل المعرّف من نوع رقم هاتف حقيقي (@s.whatsapp.net)؟ */
export function isPhoneJid(jid) {
  return /@s\.whatsapp\.net$/i.test(String(jid ?? ''));
}

/**
 * كل الصيغ المحتملة لمعرّف واحد (نص كامل، مستخدم بلا لاحقة، أرقام فقط).
 * @param {string} jid
 * @returns {string[]}
 */
export function jidCandidates(jid) {
  const raw = String(jid ?? '').trim();
  if (!raw) return [];
  const out = new Set();
  out.add(raw);
  const user = jidUser(raw);
  if (user) out.add(user);
  const digits = canonicalPhone(user || raw);
  if (digits) out.add(digits);
  return [...out];
}

/**
 * يجمع كل معرّفات المرسل المحتملة من الرسالة: JID الأساسي، ومعرّفات
 * senderPn/participantPn/Alt/Lid التي يضيفها واتساب متعدد الأجهزة.
 * @param {{ jid?: string, participant?: string, message?: object, contentInfo?: object }} input
 * @returns {string[]}
 */
export function senderIdentifiers({ jid, participant, message, contentInfo } = {}) {
  const values = [];
  const add = (v) => {
    let s = '';
    if (typeof v === 'string') s = v;
    else if (v && typeof v === 'object') s = v.jid || v.id || '';
    if (!s) return;
    for (const c of jidCandidates(s)) values.push(c);
  };
  add(jid);
  add(participant);
  const key = message?.key || {};
  add(key.remoteJid);
  add(key.participant);
  add(key.senderPn);
  add(key.participantPn);
  add(key.participantAlt);
  add(key.remoteJidAlt);
  add(key.senderLid);
  add(key.participantLid);
  add(message?.participant);
  add(message?.participantPn);
  add(message?.senderPn);
  const info = contentInfo || {};
  add(info.participant);
  add(info.participantAlt);
  add(info.participantPn);
  const phones = values.map((v) => canonicalPhone(v)).filter(Boolean);
  return [...new Set([...values, ...phones])];
}

/** يخفي وسط رقم الهاتف للعرض على غير المالك */
export function maskPhone(value) {
  const p = canonicalPhone(value) || String(value ?? '');
  if (!p) return '—';
  if (p.length <= 7) return `${p.slice(0, 2)}••`;
  return `${p.slice(0, Math.min(4, p.length - 4))}${'•'.repeat(Math.max(2, p.length - 8))}${p.slice(-4)}`;
}

/**
 * يقارن معرّفات المرسل بقائمة المالكين ويرجع نتيجة مفصّلة (للتشخيص).
 * @param {string[]} owners قائمة المالكين (أي صيغة)
 * @param {string[]|string} identifiers معرّفات المرسل المحتملة
 * @returns {{ isOwner: boolean, matched: string|null, reason: string, owners: string[], identifiers: string[] }}
 */
export function matchOwner(owners, identifiers) {
  const list = (Array.isArray(owners) ? owners : [owners])
    .map((o) => canonicalPhone(o))
    .filter((o) => o.length >= 6);
  const ids = Array.isArray(identifiers) ? identifiers : [identifiers];
  if (!list.length) {
    return {
      isOwner: false,
      matched: null,
      reason: 'قائمة المالكين فارغة (BOT_OWNERS / config.owners)',
      owners: [],
      identifiers: ids
    };
  }
  for (const id of ids) {
    const digits = canonicalPhone(id);
    if (!digits || digits.length < 6) continue;
    const hit = list.find((o) => o === digits);
    if (hit) {
      return {
        isOwner: true,
        matched: hit,
        reason: `تطابق الرقم ${hit} مع قائمة المالكين`,
        owners: list,
        identifiers: ids
      };
    }
  }
  return {
    isOwner: false,
    matched: null,
    reason: 'ما فيه معرّف للمرسل يطابق أي رقم في قائمة المالكين',
    owners: list,
    identifiers: ids
  };
}

/** يقارن معرفين بشكل متسامح مع اختلاف اللاحقة (@s.whatsapp.net / @lid) ورقم الجهاز */
export function sameUser(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const ua = jidUser(a);
  const ub = jidUser(b);
  return Boolean(ua && ub && ua === ub);
}

/** هل المرسل مالك البوت؟ يقبل معرّفًا واحدًا أو مصفوفة معرّفات */
export function isOwner(owners, sender) {
  const ids = Array.isArray(sender) ? sender : [sender];
  return matchOwner(owners, ids).isOwner;
}

/** هل المرسل مشرف في المجموعة (أو مالكها)؟ */
export function isGroupAdmin(metadata, senderJid) {
  if (!metadata || !Array.isArray(metadata.participants)) return false;
  if (metadata.owner && sameUser(metadata.owner, senderJid)) return true;
  const p = metadata.participants.find((x) => sameUser(x.id, senderJid) || sameUser(x.phoneNumber, senderJid));
  if (!p) return false;
  return p.admin === 'admin' || p.admin === 'superadmin';
}

/** هل البوت نفسه مشرف في المجموعة؟ */
export function isBotAdmin(metadata, botJid) {
  return isGroupAdmin(metadata, botJid);
}

/**
 * هل يملك المرسل صلاحية أمر إداري؟
 * المالك دائمًا. وإذا كان ownerOnlyGroupAdmin مفعّلًا (الافتراضي) فلا أحد غيره،
 * وإلا يسمح أيضًا لمشرفي المجموعة.
 */
export function canRunAdminCommand({ metadata, senderJid, owners, ownerOnlyGroupAdmin = true }) {
  if (isOwner(owners, senderJid)) return true;
  if (ownerOnlyGroupAdmin) return false;
  return isGroupAdmin(metadata, senderJid);
}
