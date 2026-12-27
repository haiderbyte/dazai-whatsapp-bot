/**
 * ملف: src/plugins/tagall.js
 * الوظيفة: منشن جميع أعضاء المجموعة (.منشن).
 * 1.10.23: أُعيدت كتابته على أسلوب GataBot-MD وLoliBot-MD الذي يعمل مع @lid:
 *   - المعرّف المستخدم في mentionedJid هو نفس p.id الموجود في بيانات المجموعة
 *     (LID في المجموعات التي تعمل بـLID، ورقم الهاتف في القديمة) — لا نحوّله
 *     إلى رقم هاتف، لأن واتساب صار يعتبر LID هو المعرّف الحقيقي، وتحويله
 *     يفشل غالبًا (خريطة Baileys لا تعرف كل الأزواج) أو لا يطابق أي مشارك
 *     فتضيع الإشارة.
 *   - نص الرسالة يحمل @<نفس المعرّف> الموجود في mentionedJid حتى يترجمه
 *     واتساب إلى اسم العضو.
 *   - يُرسل عبر sendMessage مع mentions/contextInfo.mentionedJid (وعبر relay
 *     في .مخفي) — وهو النمط الذي تستخدمه المستودعات المرجعية.
 */
import { jidUser } from '../lib/text.js';

const MENTION_SERVERS = /@(lid|hosted\.lid|s\.whatsapp\.net|hosted)$/i;

/** يطبّع معرّف عضو للإشارة: يبقي اللاحقة كما هي ويزيل لاحقة الجهاز (:رقم) */
export function normalizeMentionJid(value) {
  if (!value) return null;
  const raw = String(value).trim().replace(/:\d+@/, '@');
  if (!raw || !raw.includes('@')) return null;
  return MENTION_SERVERS.test(raw) ? raw : null;
}

/**
 * يبني قائمة أهداف المنشن من بيانات المجموعة:
 * participants.map(p => p.id) مع احتياطات (lid/phoneNumber/jid إن غاب id)،
 * بلا تكرار، ويحتفظ بكل الأعضاء (بما فيهم المرسل والبوت).
 * @returns {Promise<Array<{jid:string,user:string,phone:string|null,lid:string|null,id:string|null,name:string,mention:string}>>}
 */
export async function groupMentionTargets(metadata, sock = null) { // eslint-disable-line no-unused-vars
  const participants = metadata?.participants || [];
  const result = [];
  const seen = new Set();
  for (const raw of participants) {
    const p = typeof raw === 'string' ? { id: raw } : raw || {};
    // p.id أولًا (الطريقة المعتمدة في LID)، ثم lid ثم phoneNumber ثم jid
    const jid =
      normalizeMentionJid(p.id) ||
      normalizeMentionJid(p.lid) ||
      normalizeMentionJid(p.phoneNumber) ||
      normalizeMentionJid(p.jid);
    if (!jid) continue;
    const key = jid.toLowerCase();
    if (seen.has(key)) continue;
    const user = jidUser(jid);
    if (!user) continue;
    seen.add(key);
    result.push({
      jid,
      user,
      phone: normalizeMentionJid(p.phoneNumber) || null,
      lid: normalizeMentionJid(p.lid) || (/@lid$/i.test(jid) ? jid : null),
      id: normalizeMentionJid(p.id) || null,
      name: String(p.notify || p.name || p.pushName || '').slice(0, 60),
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
      const mentions = chunk.map((member) => member.jid);
      const header = total > 1 ? `📢 نداء للجميع (${page}/${total})` : '📢 نداء للجميع';
      const lines = [
        `╭━━━〔 ${header} 〕━━━╮`,
        note ? `┃ ${note}` : null,
        '┃',
        ...chunk.map((member) => `┃ ${member.mention}`),
        '╰━━━━━━━━━━━━━━━━━━╯'
      ].filter(Boolean);
      const body = lines.join('\n');
      try {
        if (page === 1) {
          await ctx.reply(body, { mentions });
        } else {
          await ctx.outbound.sendText(ctx.jid, body, { quoted: ctx.msg, mentions });
        }
      } catch (error) {
        ctx.logger?.warn?.({ err: error?.message, page, total }, 'تعذّر إرسال دفعة المنشن');
        return ctx.reply(`⚠️ تعذر إرسال دفعة المنشن رقم ${page} من ${total}.`);
      }
    }
    return null;
  }
};
