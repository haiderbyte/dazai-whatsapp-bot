/**
 * ملف: src/plugins/profile.js
 * الوظيفة: أمر «.بروفايل» (برفايلي/ملفي/بروفايل) — بطاقة عضو غنية:
 *         الاسم، العمر، الرقم الدولي، المستوى وشريط التقدم ▰▱ ونسبته،
 *         الرتبة في المجموعة، التاريخ واليوم والوقت، وصورة البروفايل كصورة
 *         بتعليق (مع أزرار .اوامر و.المطور). يقبل منشن أو رد أو نفس المرسل،
 *         ويعمل في الخاص والمجموعات.
 * إضافة 1.10.15: نُقل من economy.js إلى ملف مستقل وأُضيفت البطاقة الجديدة.
 */

import { frame, kv, errFrame, ORN, DIVIDER } from '../lib/frames.js';
import { extractTargetJid, formatNumber, jidUser } from '../lib/text.js';
import { formatTimeInfo } from '../lib/tools.js';
import { levelOf } from '../data/economy.js';
import { sameUser } from '../lib/permissions.js';

/** شريط تقدم ▰▱ (10 خانات) مع النسبة والمتبقي للترقية */
export function xpProgress(xp = 0, xpPerLevel = 500) {
  const per = Math.max(1, Number(xpPerLevel) || 500);
  const total = Math.max(0, Number(xp) || 0);
  const level = levelOf(total, per);
  const inLevel = Math.max(0, total - (level - 1) * per);
  const pct = Math.min(100, Math.floor((inLevel / per) * 100));
  const filled = Math.round((pct / 100) * 10);
  const bar = '▰'.repeat(filled) + '▱'.repeat(Math.max(0, 10 - filled));
  const remaining = Math.max(0, level * per - total);
  return { level, inLevel, per, pct, bar, remaining };
}

/** رتبة العضو في المجموعة بالعربية */
export function roleLabel(rec) {
  if (!rec) return 'عضو';
  if (rec.admin === 'superadmin') return 'مالك المجموعة 👑';
  if (rec.admin === 'admin') return 'مشرف 🛡️';
  return 'عضو';
}

/** رابط صورة البروفايل إن توفر (بمهلة قصيرة، ولا يرمي أبدًا) */
async function fetchProfilePicture(ctx, jid) {
  try {
    if (typeof ctx.sock?.profilePictureUrl !== 'function' || !jid) return '';
    let timer = null;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(''), 2500);
      if (typeof timer?.unref === 'function') timer.unref();
    });
    const url = await Promise.race([ctx.sock.profilePictureUrl(jid, 'image'), timeout]);
    if (timer) clearTimeout(timer);
    return typeof url === 'string' ? url : '';
  } catch {
    return '';
  }
}

/** هل للعضو بيانات محفوظة؟ (يستخدم hasUser إن وُجد وإلا يقرأ مخزن الاقتصاد مباشرة) */
function hasUserData(ctx, key) {
  if (typeof ctx.economy?.hasUser === 'function') return ctx.economy.hasUser(ctx.groupId, key);
  const g = ctx.economy?.store?.data?.groups?.[ctx.groupId];
  return Boolean(g?.users && g.users[key]);
}

/**
 * يبني بيانات بطاقة البروفايل لعضو (بلا إرسال) — قابلة للاختبار.
 * @returns {{ ok: boolean, lines?: string[], text?: string, target?: string, pictureUrl?: string, user?: object }}
 */
export async function buildProfileCard(ctx, targetJid) {
  const target = targetJid || ctx.sender;
  const isSelf = sameUser(target, ctx.sender);
  const targetKey = ctx.memberKey ? ctx.memberKey(target) || target : target;

  if (!isSelf && !hasUserData(ctx, targetKey)) {
    return { ok: false, reason: 'not_in_data', target };
  }

  const u = ctx.economy.getUser(ctx.groupId, targetKey, { create: true });
  const rec = ctx.members?.resolve ? ctx.members.resolve(target) : null;
  const rawPhone = rec?.phone ? jidUser(rec.phone) : '';
  const fallbackPhone = /@s\.whatsapp\.net$/i.test(String(targetKey)) ? jidUser(targetKey) : '';
  const phone = String(u.phone || rawPhone || fallbackPhone || '').replace(/\D/g, '');
  const memberName = ctx.members?.nameOf ? ctx.members.nameOf(targetKey) : '';
  const name =
    String(u.name || rec?.name || (memberName && memberName !== 'عضو' ? memberName : '') || (phone ? `+${phone}` : '') || jidUser(targetKey) || 'عضو').slice(0, 60);
  // نحفظ الاسم/الرقم إن اكتسبناهما من بيانات المجموعة
  const patch = {};
  if (!u.name && name && name !== 'عضو') patch.name = name;
  if (!u.phone && phone) patch.phone = phone;
  if (Object.keys(patch).length && typeof ctx.economy.setUser === 'function') {
    ctx.economy.setUser(ctx.groupId, targetKey, patch);
  }

  const xp = ctx.economy.getUser(ctx.groupId, targetKey, { create: false })?.xp ?? u.xp ?? 0;
  const prog = xpProgress(xp, ctx.cfg?.economy?.xpPerLevel || 500);
  const age = u.age !== null && u.age !== undefined && u.age !== '' ? `${u.age}` : 'غير محدد';
  const role = roleLabel(rec);
  const tz = ctx.cfg?.timezone || 'Asia/Aden';
  const now = new Date(typeof ctx.now === 'function' ? ctx.now() : Date.now());
  const time = formatTimeInfo(now, tz);

  const lines = [
    kv('الاسم', name),
    kv('العمر', age),
    kv('الهاتف', phone ? `+${phone}` : 'غير محدد'),
    DIVIDER,
    kv('المستوى', formatNumber(prog.level)),
    `${ORN.star} الخبرة: ${prog.bar} ${prog.pct}% (${formatNumber(prog.inLevel)} / ${formatNumber(prog.per)})`,
    kv('باقي للترقية', `${formatNumber(prog.remaining)} نقطة`),
    kv('الرتبة', role),
    DIVIDER,
    kv('التاريخ', `${time.gregorian} — ${time.weekday}`),
    kv('الوقت', time.time)
  ];
  const text = frame('👤 بروفايل', lines);
  const pictureUrl = await fetchProfilePicture(ctx, targetKey);
  return { ok: true, lines, text, target: targetKey, pictureUrl, user: u, progress: prog, name, phone, age, role };
}

export const profileCommands = [
  {
    id: 'profile',
    name: 'بروفايل',
    aliases: ['برفايلي', 'ملفي', 'حسابي', 'ملفي_الشخصي', 'profile'],
    category: 'economy',
    description: 'بطاقة العضو: الاسم والعمر والرقم والمستوى والتقدم والرتبة والتاريخ مع صورة الملف',
    usage: '.بروفايل | .بروفايل @عضو | (رد على رسالة العضو)',
    async run(ctx) {
      const target =
        extractTargetJid({
          mentioned: ctx.mentions,
          quotedParticipant: ctx.quotedSender || ctx.quotedParticipant,
          sender: ctx.sender
        }) || ctx.sender;
      const card = await buildProfileCard(ctx, target);
      if (!card.ok) {
        const mm = ctx.memberMention ? ctx.memberMention(target) : { text: jidUser(target), jids: [target] };
        return ctx.reply(
          errFrame(`ما فيه بيانات لهذا العضو في البوت بعد (${mm.text}). لازم يستخدم أوامر البوت أول مثل .عمل أو .ملفي.`, 'بروفايل'),
          { mentions: mm.jids }
        );
      }
      const buttons = [
        { id: 'cmd:menu', text: '📋 الأوامر' },
        { id: 'cmd:developer', text: '📋 المطور' }
      ];
      // صورة البروفايل كصورة بتعليق (مع الأزرار إن أمكن برسالة تفاعلية واحدة)
      if (card.pictureUrl && typeof ctx.outbound?.sendMenuInteractive === 'function') {
        return ctx.outbound.sendMenuInteractive(
          ctx.jid,
          {
            imageUrl: card.pictureUrl,
            body: card.text,
            footer: ctx.cfg?.botName || 'دزاري',
            buttons,
            fallbackCaption: card.text
          },
          { quoted: ctx.msg }
        );
      }
      if (card.pictureUrl && typeof ctx.outbound?.send === 'function') {
        return ctx.outbound.send(
          ctx.jid,
          { image: { url: card.pictureUrl }, caption: card.text.slice(0, 1000) },
          { quoted: ctx.msg }
        );
      }
      // بلا صورة: بطاقة مزخرفة بأزرار
      return ctx.panel('👤 بروفايل', card.lines, { buttons });
    }
  }
];

export { sameUser };
