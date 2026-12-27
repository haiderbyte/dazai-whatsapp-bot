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

/**
 * كل معرّفات عضو المجموعة المحتملة: id قد يكون @lid أو رقماً، ومع Baileys 7.3
 * تأتي phoneNumber/lid/jid/pn منفصلة. نطابق أياً منها.
 */
export function participantIdentifiers(p) {
  if (!p) return [];
  if (typeof p === 'string') return jidCandidates(p);
  const out = [];
  const add = (v) => {
    if (!v) return;
    const s = typeof v === 'string' ? v : v.jid || v.id || '';
    if (!s) return;
    for (const c of jidCandidates(s)) out.push(c);
  };
  add(p.id);
  add(p.lid);
  add(p.jid);
  add(p.phoneNumber);
  add(p.pn);
  add(p.participantPn);
  add(p.participantAlt);
  return [...new Set(out)];
}

/**
 * معرّفات البوت نفسه من sock.user (أو كائن/نص/مصفوفة):
 * id وlid وjid وphoneNumber، مع لاحقة الجهاز أو بدونها.
 */
export function botIdentifiers(user) {
  if (!user) return [];
  if (Array.isArray(user)) {
    const out = [];
    for (const u of user) {
      if (typeof u === 'string') out.push(...jidCandidates(u));
      else if (u && typeof u === 'object') out.push(...participantIdentifiers(u));
    }
    return [...new Set(out)];
  }
  if (typeof user === 'string') return jidCandidates(user);
  return participantIdentifiers(user);
}

function anySameUser(listA, listB) {
  for (const a of listA) {
    for (const b of listB) {
      if (sameUser(a, b)) return true;
    }
  }
  return false;
}

/** هل للمشارك صلاحية مشرف؟ (admin/superadmin أو الحقول البديلة) */
function participantIsAdmin(p) {
  if (!p || typeof p !== 'object') return false;
  const admin = String(p.admin || '').toLowerCase();
  return admin === 'admin' || admin === 'superadmin' || p.isAdmin === true || p.isSuperAdmin === true;
}

/** هل المرسل مشرف في المجموعة (أو مالكها)؟ يقبل نصاً أو مصفوفة معرّفات */
export function isGroupAdmin(metadata, senderJid) {
  if (!metadata || !Array.isArray(metadata.participants)) return false;
  const targets = botIdentifiers(senderJid);
  if (!targets.length) return false;
  if (metadata.owner || metadata.ownerPn) {
    const ownerIds = [
      ...(metadata.owner ? jidCandidates(metadata.owner) : []),
      ...(metadata.ownerPn ? jidCandidates(metadata.ownerPn) : [])
    ];
    if (anySameUser(ownerIds, targets)) return true;
  }
  for (const raw of metadata.participants) {
    const p = typeof raw === 'string' ? { id: raw } : raw || {};
    const ids = participantIdentifiers(p);
    if (!ids.length) continue;
    if (anySameUser(ids, targets)) return participantIsAdmin(p);
  }
  return false;
}

// معرّفات جلسة البوت الحالية (تُسجَّل من bot.js عند الاتصال: sock.user.id/lid/jid)
let activeBotIds = [];

/** نسجّل معرّفات البوت من sock.user أو من creds.me (id/lid/jid/phoneNumber) */
export function setBotIdentity(user) {
  activeBotIds = botIdentifiers(user || {});
  return activeBotIds;
}

/** نرجع معرّفات البوت المسجّلة (للتشخيص والاختبار) */
export function getBotIdentity() {
  return [...activeBotIds];
}

/** هل البوت نفسه مشرف في المجموعة؟ يقبل sock.user أو نصاً أو مصفوفة معرّفات */
export function isBotAdmin(metadata, botJid) {
  const ids = [...botIdentifiers(botJid), ...activeBotIds];
  if (!ids.length) return false;
  return isGroupAdmin(metadata, ids);
}

/** هل المعرّف هدفه البوت نفسه؟ (مقارنة مع sock.user والمعرّفات المسجّلة) */
export function isBotSelf(target, user = null) {
  if (!target) return false;
  const botIds = [...botIdentifiers(user || {}), ...activeBotIds].filter(Boolean);
  if (!botIds.length) return false;
  return anySameUser(botIdentifiers(target), botIds);
}

/**
 * حماية البوت من الطرد والتنزيل (1.10.23):
 * نلفّ sock.groupParticipantsUpdate بحيث لا يمكن لأي مسار كود طرد البوت
 * (remove) أو تنزيله من الإشراف (demote)؛ إذا كان البوت هو الهدف الوحيد
 * لا نستدعي واتساب أصلًا، وإذا كان مع غيره نستثنيه ونكمل للآخرين.
 */
export function protectBotFromGroupUpdates(sock, logger = null) {
  if (!sock || typeof sock.groupParticipantsUpdate !== 'function' || sock.__botShielded) return sock;
  const original = sock.groupParticipantsUpdate.bind(sock);
  sock.groupParticipantsUpdate = async (jid, participants = [], action) => {
    if (action === 'remove' || action === 'demote') {
      const list = Array.isArray(participants) ? participants : [participants];
      const safe = list.filter((p) => {
        if (isBotSelf(p, sock?.user || null)) {
          logger?.warn?.({ jid, action }, 'حماية البوت: تم تجاهل محاولة طرد/تنزيل البوت');
          return false;
        }
        return true;
      });
      if (!safe.length) return [];
      return original(jid, safe, action);
    }
    return original(jid, participants, action);
  };
  try {
    sock.__botShielded = true;
  } catch {
    // الكائن مغلق — نكمل، اللففة أُضيفت أصلًا
  }
  return sock;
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
