/**
 * ملف: src/plugins/tagall.js
 * الوظيفة: أمر «.منشن» (1.10.16) — منشن كل أعضاء المجموعة في رسالة واحدة
 *         (دفعات 40 إشارة). المشكلة القديمة: بعض مجموعات واتساب صارت تعطي
 *         المشاركين معرّف @lid فقط بلا رقم هاتف، وواتساب لا يترجم @lid إلى اسم
 *         فيطبع رقماً خاماً مثل @159266497376496. الحل: نحوّل كل @lid إلى رقم
 *         الهاتف (PN) عبر خريطة Baileys 7 (sock.signalRepository.lidMapping)
 *         مع ذاكرة مؤقتة (src/lib/lid-resolver.js)، ونستخدم الرقم نفسه في
 *         mentions وفي نص الرسالة (@رقم) فيظهر اسم العضو. أي lid ما ينحول
 *         يبقى بمعرّفه الأصلي بلا كسر.
 */
import { jidUser } from '../lib/text.js';
import { resolveLidsToPns, normalizePnJid } from '../lib/lid-resolver.js';

const PHONE_RE = /@s\.whatsapp\.net$/i;
const LID_RE = /@lid$/i;

/**
 * يبني قائمة الإشارات من بيانات المجموعة:
 * 1) phoneNumber الجاهز في العضو إن وُجد،
 * 2) وإلا تحويل lid إلى رقم هاتف عبر خريطة Baileys،
 * 3) وإلا يبقى id/lid الأصلي.
 * ترجع عناصر بلا تكرار: { jid, user, phone, lid, id, mention }.
 */
export async function groupMentionTargets(metadata, sock = null) {
  const list = metadata?.participants || [];
  const entries = [];
  const seen = new Set();
  for (const raw of list) {
    const p = typeof raw === 'string' ? { id: raw } : raw || {};
    const cands = [p.phoneNumber, p.lid, p.id, p.jid].filter(Boolean).map(String);
    const explicitPhone = cands.find((c) => PHONE_RE.test(c)) || null;
    const lid = p.lid ? String(p.lid) : cands.find((c) => LID_RE.test(c)) || null;
    const id = p.id ? String(p.id) : cands[0] || '';
    const base = explicitPhone || id || lid;
    if (!base) continue;
    const keys = new Set([...cands, base].map((c) => jidUser(c)).filter(Boolean));
    if (!keys.size) continue;
    if ([...keys].some((k) => seen.has(k))) continue;
    for (const k of keys) seen.add(k);
    entries.push({
      id: id || null,
      lid,
      phone: explicitPhone,
      name: String(p.notify || p.name || p.pushName || '').slice(0, 60)
    });
  }
  const need = entries.filter((e) => !e.phone && e.lid).map((e) => e.lid);
  if (need.length && sock) {
    const map = await resolveLidsToPns(need, sock);
    for (const e of entries) {
      if (e.phone || !e.lid) continue;
      const pn = normalizePnJid(map?.get?.(e.lid) || map?.get?.(e.lid.toLowerCase()));
      if (pn) e.phone = pn;
    }
  }
  const out = [];
  for (const e of entries) {
    const jid = e.phone || e.id || e.lid;
    if (!jid) continue;
    out.push({
      jid,
      user: jidUser(jid),
      phone: e.phone || null,
      lid: e.lid || null,
      id: e.id || null,
      name: e.name,
      mention: e.phone ? `@${jidUser(e.phone)}` : `@${jidUser(jid)}`
    });
  }
  return out;
}

export const tagAllCommand = {
  id: 'tagAll',
  name: 'منشن',
  aliases: ['تاك_الكل', 'منشن_الكل', 'الكل', 'منشن', 'تاك_للكل', 'tagall'],
  category: 'admin',
  description: 'منشن كل الأعضاء برسالة',
  usage: '.تاك_الكل اجتماع الليلة 8',
  groupOnly: true,
  adminOnly: true,
  async run(ctx) {
    const members = await groupMentionTargets(ctx.metadata, ctx.sock);
    if (!members.length) return ctx.reply('ما لقيت أعضاء المجموعة.');
    const note = (ctx.rest || '📣 نداء للجميع').trim();
    const size = 40;
    const total = Math.ceil(members.length / size);
    for (let i = 0; i < members.length; i += size) {
      const page = Math.floor(i / size) + 1;
      const chunk = members.slice(i, i + size);
      const ids = chunk.map((m) => m.jid);
      const header = total > 1 ? `📢 نداء للجميع (${page}/${total})` : '📢 نداء للجميع';
      const lines = [
        `╭━━━〔 ${header} 〕━━━╮`,
        note ? `┃ ${note}` : null,
        '┃',
        ...chunk.map((m) => `┃ ${m.mention}`),
        '╰━━━━━━━━━━━━━━━━━━╯'
      ].filter(Boolean);
      const body = lines.join('\n');
      if (page === 1) await ctx.reply(body, { mentions: ids });
      else await ctx.outbound.sendText(ctx.jid, body, { quoted: ctx.msg, mentions: ids });
    }
    return null;
  }
};
