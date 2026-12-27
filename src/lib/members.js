/**
 * ملف: src/lib/members.js
 * الوظيفة: Resolver موحّد لأعضاء المجموعة: يبني من groupMetadata.participants
 *         (id/lid/phoneNumber/jid) ودفتر pushNames خريطة واحدة لكل عضو،
 *         فيحوّل @lid إلى رقم الهاتف (أو العكس) ويعطي مفتاحًا ثابتًا للتخزين
 *         (نقاط/رصيد/ألعاب/تحذيرات) واسمًا للعرض بدل طباعة أرقام LID الخام.
 */
import { jidUser } from './text.js';
import { sameUser } from './permissions.js';

const PHONE_RE = /@s\.whatsapp\.net$/i;
const LID_RE = /@lid$/i;

function unique(list) {
  const out = [];
  const seen = new Set();
  for (const v of list) {
    if (!v) continue;
    const s = String(v).trim();
    if (!s) continue;
    if (seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

/** ينظّف معرّفًا ويضيف لاحقته إن جاء أرقامًا فقط (phone افتراضيًا، lid للأرقام الطويلة 14+) */
export function normalizeMemberJid(value, hint = '') {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  if (raw.includes('@')) return raw;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (hint === 'lid' || digits.length >= 14) return `${digits}@lid`;
  return `${digits}@s.whatsapp.net`;
}

function idsFrom(raw) {
  const p = typeof raw === 'string' ? { id: raw } : raw || {};
  return {
    p,
    ids: unique([
      p.phoneNumber ? normalizeMemberJid(p.phoneNumber, 'phone') : '',
      p.jid ? normalizeMemberJid(p.jid, 'phone') : '',
      p.lid ? normalizeMemberJid(p.lid, 'lid') : '',
      p.id ? normalizeMemberJid(p.id, LID_RE.test(String(p.id)) ? 'lid' : '') : '',
      p.pn ? normalizeMemberJid(p.pn, 'phone') : '',
      p.participantPn ? normalizeMemberJid(p.participantPn, 'phone') : '',
      p.participantAlt ? normalizeMemberJid(p.participantAlt, '') : ''
    ])
  };
}

function adminRole(p) {
  const admin = String(p?.admin || '').toLowerCase();
  if (admin === 'superadmin' || p?.isSuperAdmin === true) return 'superadmin';
  if (admin === 'admin' || p?.isAdmin === true) return 'admin';
  return null;
}

function userKey(jid) {
  return jidUser(jid) || '';
}

function sameMemberIds(a, b) {
  for (const x of a) {
    for (const y of b) {
      if (sameUser(x, y) || userKey(x) === userKey(y)) return true;
    }
  }
  return false;
}

/**
 * ينشئ دليل أعضاء من metadata ودفتر الأسماء.
 * @param {{ metadata?: object, pushNames?: Map|object, extra?: Array }} opts
 */
export function createMemberDirectory({ metadata, pushNames, extra = [] } = {}) {
  const lookName = (ids) => {
    for (const id of ids) {
      const u = userKey(id);
      const candidates = [id, u];
      for (const c of candidates) {
        let n = '';
        if (typeof pushNames?.get === 'function') n = pushNames.get(c) || '';
        else if (pushNames && typeof pushNames === 'object') n = pushNames[c] || '';
        if (n) return String(n).slice(0, 60);
      }
    }
    return '';
  };

  const records = [];
  const append = (raw, { nameHint = '' } = {}) => {
    const { p, ids } = idsFrom(raw);
    const name = String(p.notify || p.name || p.pushName || nameHint || lookName(ids) || '').slice(0, 60);
    const role = adminRole(p);
    let rec = records.find((r) => sameMemberIds(r.ids, ids));
    if (!rec) {
      rec = { ids: [...ids], names: [], phone: '', lid: '', admin: null };
      records.push(rec);
    } else {
      rec.ids = unique([...rec.ids, ...ids]);
    }
    if (name && !rec.names.includes(name)) rec.names.unshift(name);
    const phoneId = ids.find((x) => PHONE_RE.test(x)) || '';
    const lidId = ids.find((x) => LID_RE.test(x)) || '';
    if (phoneId) rec.phone = phoneId;
    if (lidId) rec.lid = lidId;
    if (role === 'superadmin' || (role === 'admin' && rec.admin !== 'superadmin')) rec.admin = role;
    if (p.isAdmin && !rec.admin) rec.admin = 'admin';
    if (p.isSuperAdmin) rec.admin = 'superadmin';
    return rec;
  };

  for (const raw of metadata?.participants || []) append(raw);
  for (const raw of extra) append(raw);

  const finalize = (rec) => {
    const name = rec.names[0] || lookName([rec.phone, rec.lid, ...rec.ids].filter(Boolean));
    const key = rec.phone || rec.lid || rec.ids[0] || '';
    return {
      found: true,
      ids: rec.ids,
      phone: rec.phone || '',
      lid: rec.lid || '',
      key,
      jid: key,
      name: name || '',
      admin: rec.admin || null,
      isAdmin: Boolean(rec.admin)
    };
  };

  const all = () => records.map(finalize);

  const resolve = (input) => {
    if (!input) {
      return { found: false, ids: [], phone: '', lid: '', key: '', jid: '', name: '', admin: null, isAdmin: false };
    }
    let raw = input;
    if (typeof input === 'object') {
      // كائن عضو (p.id/p.lid/p.phoneNumber) أو كائن نتيجة سابقة
      if (input.key && input.jid && Array.isArray(input.ids)) return input;
      raw = input.phoneNumber || input.phone || input.lid || input.jid || input.id || '';
    }
    const ids = idsFrom(raw).ids;
    if (!ids.length) {
      return { found: false, ids: [], phone: '', lid: '', key: '', jid: '', name: '', admin: null, isAdmin: false };
    }
    let rec = records.find((r) => sameMemberIds(r.ids, ids));
    if (rec) return finalize(rec);
    // عضو غير موجود في بيانات المجموعة (محادثة خاصة أو عضو قديم): نبني سجلًا مؤقتًا
    const phone = ids.find((x) => PHONE_RE.test(x)) || '';
    const lid = ids.find((x) => LID_RE.test(x)) || '';
    const temp = append({ id: ids[0], ...(phone ? { phoneNumber: phone } : {}), ...(lid ? { lid } : {}) });
    const res = finalize(temp);
    res.found = false;
    return res;
  };

  const keyOf = (input) => resolve(input).key || '';
  const nameOf = (input) => {
    const r = resolve(input);
    if (r.name) return r.name;
    if (r.phone) return jidUser(r.phone);
    return 'عضو';
  };
  /**
   * شكل الإشارة النصية: phone → @رقم + jid في mentions،
   * بلا phone لكن فيه اسم → الاسم كنص عادي بلا @، وإلا «عضو».
   */
  const mentionOf = (input) => {
    const r = resolve(input);
    if (r.phone) {
      const user = jidUser(r.phone);
      return { text: `@${user}`, jids: [r.phone], key: r.key };
    }
    if (r.name) return { text: r.name, jids: [], key: r.key };
    return { text: 'عضو', jids: [], key: r.key || r.jid || '' };
  };
  const mentionJids = (inputs = []) => {
    const jids = [];
    for (const i of inputs) for (const j of mentionOf(i).jids || []) if (j) jids.push(j);
    return unique(jids);
  };

  const admins = () => all().filter((r) => r.isAdmin);
  const owner = () => all().find((r) => r.admin === 'superadmin') || null;

  return {
    resolve,
    keyOf,
    nameOf,
    mentionOf,
    mentionJids,
    all,
    admins,
    owner,
    records: all
  };
}

/** دالة مساعدة سريعة لعرض الإشارة من ctx أو بدون resolver */
export function memberMentionText(ctx, jid) {
  if (ctx?.members?.mentionOf) return ctx.members.mentionOf(jid);
  return { text: `@${jidUser(jid)}`, jids: jid ? [jid] : [] };
}
