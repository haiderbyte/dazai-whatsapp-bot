/**
 * ملف: src/plugins/tagall.js
 * الوظيفة: منشن جميع أعضاء المجموعة.
 * Baileys 7: دعم @lid وتحويله إلى @s.whatsapp.net.
 */

import { jidUser } from '../lib/text.js';
import {
  resolveLidsToPns,
  normalizePnJid
} from '../lib/lid-resolver.js';

const PHONE_RE = /@s\.whatsapp\.net$/i;
const LID_RE = /@lid$/i;

function cleanJid(value) {
  if (!value) return null;
  const jid = String(value).trim();
  if (!jid || !jid.includes('@')) return null;
  return jid;
}

function getMapValue(map, key) {
  if (!map || !key) return null;
  if (typeof map.get === 'function') {
    return map.get(key) || map.get(key.toLowerCase()) || null;
  }
  if (typeof map === 'object') {
    return map[key] || map[key.toLowerCase()] || null;
  }
  return null;
}

export async function groupMentionTargets(metadata, sock = null) {
  const participants = metadata?.participants || [];
  const entries = [];
  for (const raw of participants) {
    const p = typeof raw === 'string' ? { id: raw } : raw || {};
    const candidates = [p.phoneNumber, p.lid, p.id, p.jid].map(cleanJid).filter(Boolean);
    const explicitPhone = candidates.find(jid => PHONE_RE.test(jid)) || null;
    const lid = cleanJid(p.lid) || candidates.find(jid => LID_RE.test(jid)) || null;
    const id = cleanJid(p.id) || cleanJid(p.jid) || candidates[0] || null;
    const phone = explicitPhone || candidates.find(jid => PHONE_RE.test(jid)) || null;
    if (!id && !lid && !phone) continue;
    entries.push({
      id, lid, phone,
      name: String(p.notify || p.name || p.pushName || '').slice(0, 60)
    });
  }
  const neededLids = [...new Set(entries.filter(e => !e.phone && e.lid).map(e => e.lid))];
  if (neededLids.length && sock) {
    try {
      const mapping = await resolveLidsToPns(neededLids, sock);
      for (const entry of entries) {
        if (entry.phone || !entry.lid) continue;
        const mapped = getMapValue(mapping, entry.lid);
        const pn = normalizePnJid(mapped);
        if (pn && PHONE_RE.test(pn)) entry.phone = pn;
      }
    } catch (error) {
      console.error('[TAGALL] LID resolution failed:', error?.message || error);
    }
  }
  const result = [];
  const seen = new Set();
  for (const entry of entries) {
    const jid = cleanJid(entry.phone || entry.id || entry.lid);
    if (!jid) continue;
    const key = jid.toLowerCase();
    if (seen.has(key)) continue;
    const user = jidUser(jid);
    if (!user) continue;
    seen.add(key);
    result.push({
      jid, user,
      phone: entry.phone || null,
      lid: entry.lid || null,
      id: entry.id || null,
      name: entry.name,
      mention: `@${user}`
    });
  }
  return result;
}

export const tagAllCommand = {
  id: 'tagAll',
  name: 'منشن',
  aliases: ['تاك_الكل', 'منشن_الكل', 'الكل', 'تاك_للكل', 'tagall'],
  category: 'admin',
  description: 'منشن جميع أعضاء المجموعة برسائل مقسمة.',
  usage: '.منشن اجتماع الليلة 8',
  groupOnly: true,
  adminOnly: true,
  async run(ctx) {
    const members = await groupMentionTargets(ctx.metadata, ctx.sock);
    if (!members.length) return ctx.reply('ما لقيت أعضاء المجموعة.');
    const note = String(ctx.rest || '📣 نداء للجميع').trim();
    const size = 40;
    const total = Math.ceil(members.length / size);
    for (let i = 0; i < members.length; i += size) {
      const page = Math.floor(i / size) + 1;
      const chunk = members.slice(i, i + size);
      const mentions = chunk.map(member => member.jid);
      const header = total > 1 ? `📢 نداء للجميع (${page}/${total})` : '📢 نداء للجميع';
      const lines = [
        `╭━━━〔 ${header} 〕━━━╮`,
        note ? `┃ ${note}` : null,
        '┃',
        ...chunk.map(member => `┃ ${member.mention}`),
        '╰━━━━━━━━━━━━━━━━━━╯'
      ].filter(Boolean);
      const body = lines.join('\n');
      try {
        if (page === 1) await ctx.reply(body, { mentions });
        else await ctx.outbound.sendText(ctx.jid, body, { quoted: ctx.msg, mentions });
      } catch (error) {
        console.error(`[TAGALL] Failed at page ${page}:`, error?.message || error);
        return ctx.reply(`⚠️ تعذر إرسال دفعة المنشن رقم ${page} من ${total}.`);
      }
    }
    return null;
  }
};
