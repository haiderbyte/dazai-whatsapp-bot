/**
 * Ù…Ù„Ù: src/lib/members.js
 * Ø§Ù„ÙˆØ¸ÙŠÙØ©: Resolver Ù…ÙˆØ­Ù‘Ø¯ Ù„Ø£Ø¹Ø¶Ø§Ø¡ Ø§Ù„Ù…Ø¬Ù…ÙˆØ¹Ø©: ÙŠØ¨Ù†ÙŠ Ù…Ù† groupMetadata.participants
 *         (id/lid/phoneNumber/jid) ÙˆØ¯ÙØªØ± pushNames Ø®Ø±ÙŠØ·Ø© ÙˆØ§Ø­Ø¯Ø© Ù„ÙƒÙ„ Ø¹Ø¶ÙˆØŒ
 *         ÙÙŠØ­ÙˆÙ‘Ù„ @lid Ø¥Ù„Ù‰ Ø±Ù‚Ù… Ø§Ù„Ù‡Ø§ØªÙ (Ø£Ùˆ Ø§Ù„Ø¹ÙƒØ³) ÙˆÙŠØ¹Ø·ÙŠ Ù…ÙØªØ§Ø­Ù‹Ø§ Ø«Ø§Ø¨ØªÙ‹Ø§ Ù„Ù„ØªØ®Ø²ÙŠÙ†
 *         (Ù†Ù‚Ø§Ø·?Ø±ØµÙŠØ¯/Ø£Ù„Ø¹Ø§Ø¨/ØªØ­Ø°ÙŠØ±Ø§Øª) ÙˆØ§Ø³Ù…Ù‹Ø§ Ù„Ù„Ø¹Ø±Ø¶ Ø¨Ø¯Ù„ Ø·Ø¨Ø§Ø¹Ø© Ø£Ø±Ù‚Ø§Ù… LID Ø§Ù„Ø®Ø§Ù….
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

/** ÙŠÙ†Ø¸Ù‘Ù Ù…Ø¹Ø±Ù‘ÙÙ‹Ø§ ÙˆÙŠØ¶ÙŠÙ Ù„Ø§Ø­Ù‚ØªÙ‡ Ø¥Ù† Ø¬Ø§Ø¡ Ø£Ø±Ù‚Ø§Ù…Ù‹Ø§ ÙÙ‚Ø· (phone Ø§ÙØªØ±Ø§Ø¶ÙŠÙ‹Ø§ØŒ lid Ù„Ù„Ø£Ø±Ù‚Ø§Ù… Ø§Ù„Ø·ÙˆÙŠÙ„Ø© 14+) */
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
      p.phoneNumber ? normalizeMemberId(p.phoneNumber, 'phone') : '',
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
 * ÙŠØ†Ø´Ø¦ ÙƒÙ„ÙŠÙ„ Ø£Ø¹Ø¶Ø§Ø¡ Ù…Ù† metadata ÙˆØ¯ÙØªØ± Ø§Ù„Ø£Ø±Ù…Ø§Ø¡.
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
      // ÙƒØ§Ø¦Ù† Ø¹ÙˆØ¸ (p.id/p.lid/p.phoneNumber) Ø£Ùˆ ÙƒØ§Ø¦Ù† Ù†Ø¶*¶b¶c6+6*H6,ö)ö*6`¶*BˆYˆ
[œ]šÙ^H	‰ˆ[œ]ššY	‰ˆ\œ˜^Kš\Ğ\œ˜^J[œ]šYÊJH™]\›ˆ[œ]Âˆ˜]ÈH[œ]œÛ™S[X™\ˆ[œ]œÛ™H[œ]›Y[œ]ššY[œ]šY	ÉÎÂˆBˆÛÛœİYÈHYÑœ›ÛJ˜]ÊKšYÎÂˆYˆ
ZYË›[™İ
HÂˆ™]\›ˆÈ›İ[™ˆ˜[ÙKYÎˆ×KÛ™Nˆ	ÉËYˆ	ÉËÙ^Nˆ	ÉËšYˆ	ÉË˜[YNˆ	ÉËYZ[ˆ[\ĞYZ[ˆ˜[ÙHNÂˆBˆ]™XÈH™XÛÜ™Ë™š[™

ŠHOˆØ[YSY[X™\’YÊ‹šYËYÊJNÂˆYˆ
™XÊH™]\›ˆš[˜[^™J™XÊNÂˆËÈ6.v-¶b6.¶b¶,H6avb6+6b6+È6`vbˆ6*6b¶)öa¶)ö*ˆ6)öa6av+6avb6.v*H
6av+v)ö+ö*ö*H6+¶)ö-v*H6(öb6.v-¶b6`¶+öb¶aJNˆ6a¶*6a¶bˆ6,ö+6a6bö)È6av)6`¶*¶bö)ÂˆÛÛœİÛ™HHYË™š[™


HOˆÓ‘WÔ‘K\İ

JH	ÉÎÂˆÛÛœİYHYË™š[™


HOˆQÔ‘K\İ

JH	ÉÎÂˆÛÛœİ[\H\[™
ÈYˆYÖÌK‹‹ŠÛ™HÈÈÛ™S[X™\ˆÛ™HHˆßJK‹‹ŠYÈÈYHˆßJHJNÂˆÛÛœİ™\ÈHš[˜[^™J[\
NÂˆ™\Ë™›İ[™H˜[ÙNÂˆ™]\›ˆ™\ÎÂˆNÂ‚ˆÛÛœİÙ^SÙˆH
[œ]
HOˆ™\ÛÛ™J[œ]
KšÙ^H	ÉÎÂˆÛÛœİ˜[YSÙˆH
[œ]
HOˆÂˆÛÛœİˆH™\ÛÛ™J[œ]
NÂˆYˆ
‹›˜[YJH™]\›ˆ‹›˜[YNÂˆYˆ
‹œÛ™JH™]\›ˆšY\Ù\Š‹œÛ™JNÂˆ™]\›ˆ	ö.v-¶b	ÎÂˆNÂˆÊŠ‚ˆ
ˆ6-6`öa6)öa6)v-6)ö,v*H6)öa6a¶-vb¶*NˆÛ™H8¡¤ˆ6,v`¶aH
ÈšY6`vbˆY[[Ûœö#ˆ
ˆ6*6a6)ÈÛ™H6a6`öaˆ6`vb¶aÈ6)ö,öaH8¡¤ˆ6)öa6)ö,öaH6`öa¶-H6.v)ö+öbˆ6*6a6)È6#6b6)va6)È0ªö.v-¶b0®Ë‚ˆ
‹ÂˆÛÛœİY[[Û“ÙˆH
[œ]
HOˆÂˆÛÛœİˆH™\ÛÛ™J[œ]
NÂˆYˆ
‹œÛ™JHÂˆÛÛœİ\Ù\ˆHšY\Ù\Š‹œÛ™JNÂˆ™]\›ˆÈ^ˆ	İ\Ù\ŸXšYÎˆÜ‹œÛ™WKÙ^Nˆ‹šÙ^HNÂˆBˆYˆ
‹›˜[YJH™]\›ˆÈ^ˆ‹›˜[YKšYÎˆ×KÙ^Nˆ‹šÙ^HNÂˆ™]\›ˆÈ^ˆ	ö.v-¶b	ËšYÎˆ×KÙ^Nˆ‹šÙ^H‹ššY	ÉÈNÂˆNÂˆÛÛœİY[[Û’šYÈH
[œ]ÈH×JHOˆÂˆÛÛœİšYÈH×NÂˆ›Üˆ
ÛÛœİHÙˆ[œ]ÊH›Üˆ
ÛÛœİˆÙˆY[[Û“ÙŠJKššYÈ×JHYˆ
ŠHšYËœ\Ú
ŠNÂˆ™]\›ˆ[š\]YJšYÊNÂˆNÂ‚ˆÛÛœİYZ[œÈH

HOˆ[

K™š[\Š
ŠHOˆ‹š\ĞYZ[ŠNÂˆÛÛœİİÛ™\ˆH

HOˆ[

K™š[™

ŠHOˆ‹˜YZ[ˆOOH	Üİ\\˜YZ[‰ÊH[Â‚ˆ™]\›ˆÂˆ™\ÛÛ™KˆÙ^SÙ‹ˆ˜[YSÙ‹ˆY[[Û“Ù‹ˆY[[Û’šYËˆ[ˆYZ[œËˆİÛ™\‹ˆ™XÛÜ™Îˆ[ˆNÂŸB‚‹ÊŠˆ6+ö)öa6*H6av,ö)ö.v+ö*H6,ö,vb¶.v*H6a6.v,v-ˆ6)öa6)v-6)ö,v*H6avaˆİ6(öb6*6+öb6aˆ™\ÛÛ™\ˆ
‹Â™^Ü[˜İ[ÛˆY[X™\“Y[[Û•^
İšY
HÂˆYˆ
İË›Y[X™\œÏË›Y[[Û“ÙŠH™]\›ˆİ›Y[X™\œË›Y[[Û“ÙŠšY
NÂˆ™]\›ˆÈ^ˆ	ÚšY\Ù\ŠšY
_XšYÎˆšYÈÚšYHˆ×HNÂŸB