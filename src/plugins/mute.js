/**
 * ملف: src/plugins/mute.js
 * الوظيفة: أمرا «.كتم» و«.فك_كتم» داخل المجموعة (للمشرفين/المالك):
 *         يكتم عضوًا (بمنشن أو رد أو رقم) فيتجاهل البوت رسائله ويحذفها إن كان
 *         مشرفًا، ويفك الكتم عنه. حماية: مالك البوت، البوت نفسه، وصاحب المجموعة.
 *         الكتم مستقل تمامًا عن التحذيرات — فك الكتم لا يحذف التحذيرات.
 * إضافة 1.10.15 (طلب المالك).
 */

import { DIVIDER, kv, errFrame } from '../lib/frames.js';
import { extractTargetJid, jidUser } from '../lib/text.js';
import { sameUser, isOwner, botIdentifiers, getBotIdentity } from '../lib/permissions.js';

/** العضو المستهدف من الإشارة أو الرد */
function targetOf(ctx) {
  return extractTargetJid({
    mentioned: ctx.mentions,
    quotedParticipant: ctx.quotedSender || ctx.quotedParticipant,
    sender: null
  });
}

function isBotTarget(ctx, target) {
  if (!target) return false;
  const ids = [...botIdentifiers(ctx?.sock?.user || {}), ...getBotIdentity(), ctx?.botJid || ''].filter(Boolean);
  return ids.some((id) => sameUser(id, target));
}

/** هل الهدف صاحب المجموعة؟ (superadmin أو metadata.owner/ownerPn) */
function isGroupOwner(ctx, target) {
  const meta = ctx.metadata || {};
  if (meta.owner && sameUser(meta.owner, target)) return true;
  if (meta.ownerPn && sameUser(meta.ownerPn, target)) return true;
  const rec = ctx.members?.resolve ? ctx.members.resolve(target) : null;
  if (rec?.admin === 'superadmin') return true;
  // فحص مباشر من participants
  for (const p of meta.participants || []) {
    const obj = typeof p === 'string' ? { id: p } : p || {};
    const ids = [obj.id, obj.lid, obj.phoneNumber, obj.jid].filter(Boolean);
    if (ids.some((id) => sameUser(id, target))) {
      if (obj.admin === 'superadmin') return true;
      if (obj.admin === 'admin') return false;
    }
  }
  return false;
}

function mentionFor(ctx, jid) {
  if (ctx?.memberMention) return ctx.memberMention(jid);
  return { text: `@${jidUser(jid)}`, jids: jid ? [jid] : [] };
}

function mutedList(ctx) {
  const cur = ctx.groups.get(ctx.jid);
  return Array.isArray(cur.muted) ? cur.muted : [];
}

function matchesMuted(entry, ids) {
  return ids.some((id) => sameUser(entry, id) || (jidUser(entry) && jidUser(entry) === jidUser(id)));
}

function idsOf(ctx, target) {
  const rec = ctx.members?.resolve ? ctx.members.resolve(target) : null;
  return [target, rec?.key, ...(rec?.ids || [])].filter(Boolean);
}

const guard = { groupOnly: true, adminOnly: true };

export const muteCommands = [
  {
    id: 'muteMember',
    name: 'كتم',
    aliases: ['اسكت', 'mute_member'],
    category: 'admin',
    description: 'كتم عضو في المجموعة (منشن/رد) — البوت يتجاهله ويحذف رسائله',
    usage: '.كتم @عضو | (رد على رسالته)',
    ...guard,
    async run(ctx) {
      const target = targetOf(ctx);
      if (!target) {
        return ctx.reply(errFrame('حدد العضو: رد على رسالته أو أشر عليه ثم اكتب .كتم', 'كتم'));
      }
      if (sameUser(target, ctx.sender)) return ctx.reply(errFrame('ما تقدر تكتم نفسك.', 'كتم'));
      const ids = idsOf(ctx, target);
      if (ctx.cfg?.owners && isOwner(ctx.cfg.owners, ids)) {
        return ctx.reply(errFrame('ما يمكن كتم صاحب البوت.', 'كتم'));
      }
      if (isBotTarget(ctx, target)) return ctx.reply(errFrame('ما أقدر أكتم نفسي.', 'كتم'));
      if (isGroupOwner(ctx, target)) {
        return ctx.reply(errFrame('ما يمكن كتم صاحب المجموعة.', 'كتم'));
      }
      const targetKey = ctx.memberKey ? ctx.memberKey(target) || target : target;
      const cur = mutedList(ctx);
      if (!cur.some((e) => matchesMuted(e, ids))) cur.push(targetKey);
      ctx.groups.update(ctx.jid, { muted: cur });
      const mm = mentionFor(ctx, targetKey);
      return ctx.panel(
        '🔇 كتم عضو',
        [
          `تم كتم ${mm.text} داخل المجموعة.`,
          kv('المكتومون', `${cur.length}`),
          DIVIDER,
          'الكتم مستقل عن التحذيرات — فك الكتم لا يحذف التحذيرات.'
        ],
        { mentions: mm.jids }
      );
    }
  },
  {
    id: 'unmuteMember',
    name: 'فك_كتم',
    aliases: ['فك كتم', 'الغاء_الكتم', 'فك_كتم_العضو', 'unmute_member'],
    category: 'admin',
    description: 'رفع الكتم عن عضو في المجموعة (بلا مسح تحذيراته)',
    usage: '.فك_كتم @عضو | (رد على رسالته)',
    ...guard,
    async run(ctx) {
      const target = targetOf(ctx);
      if (!target) {
        return ctx.reply(errFrame('حدد العضو: رد على رسالته أو أشر عليه ثم اكتب .فك_كتم', 'فك كتم'));
      }
      const ids = idsOf(ctx, target);
      const cur = mutedList(ctx);
      const next = cur.filter((e) => !matchesMuted(e, ids));
      const removed = next.length !== cur.length;
      if (removed) ctx.groups.update(ctx.jid, { muted: next });
      const targetKey = ctx.memberKey ? ctx.memberKey(target) || target : target;
      const mm = mentionFor(ctx, targetKey);
      return ctx.panel(
        '🔊 فك الكتم',
        [
          removed ? `تم فك الكتم عن ${mm.text}.` : `${mm.text} ما كان مكتومًا.`,
          kv('المكتومون الآن', `${next.length}`),
          DIVIDER,
          'التحذيرات لم تُمس — فك الكتم لا يحذف التحذيرات.'
        ],
        { mentions: mm.jids }
      );
    }
  }
];
