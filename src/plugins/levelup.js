/**
 * ملف: src/plugins/levelup.js
 * الوظيفة: أمر «.ليفل» (لفل/levelup) — بطاقة ترقية المستوى من Stellar عبر
 *         Dazai API (/api/levelup): صورة فيها صورة العضو مع اسمه ومستواه وخبرته.
 *         يقبل منشن أو رد أو نفس المرسل، ويعمل في الخاص والمجموعات.
 */

import { errFrame } from '../lib/frames.js';
import { extractTargetJid, formatNumber, jidUser } from '../lib/text.js';
import { levelOf } from '../data/economy.js';
import { dazaiErrorText } from '../lib/dazai-api.js';
import { dazaiMediaFor, DEFAULT_WELCOME_AVATAR } from '../lib/stellar-media.js';

/** رابط صورة العضو إن توفر (بمهلة قصيرة، ولا يرمي أبدًا) */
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

/** يحسب بيانات بطاقة المستوى من نقاط الخبرة */
export function levelupStats(xp = 0, xpPerLevel = 500) {
  const per = Math.max(1, Number(xpPerLevel) || 500);
  const total = Math.max(0, Math.floor(Number(xp) || 0));
  const level = levelOf(total, per);
  const inLevel = Math.max(0, total - (level - 1) * per);
  const pct = Math.min(100, Math.floor((inLevel / per) * 100));
  return { level, xp: inLevel, total, per, pct };
}

/** يبني وسائط طلب /api/levelup */
export function levelupParams({ avatar, name, level, xp }) {
  const lvl = Number(level);
  const points = Number(xp);
  return {
    avatar: String(avatar || ''),
    name: String(name || '').replace(/\s+/g, ' ').trim().slice(0, 60),
    level: Number.isFinite(lvl) ? Math.max(1, Math.trunc(lvl)) : 1,
    xp: Number.isFinite(points) ? Math.max(0, Math.trunc(points)) : 0,
  };
}

/** «.ليفل»: بطاقة ترقية المستوى */
export async function runLevelup(ctx) {
  const target =
    extractTargetJid({
      mentioned: ctx.mentions,
      quotedParticipant: ctx.quotedSender || ctx.quotedParticipant,
      sender: ctx.sender,
    }) || ctx.sender;
  const key = ctx.memberKey ? ctx.memberKey(target) || target : target;
  const u = ctx.economy?.getUser ? ctx.economy.getUser(ctx.groupId, key, { create: true }) : {};
  const per = ctx.cfg?.economy?.xpPerLevel || 500;
  const stats = levelupStats(u?.xp ?? 0, per);
  const memberName = ctx.members?.nameOf ? ctx.members.nameOf(key) : '';
  const name = String(
    u?.name || (memberName && memberName !== 'عضو' ? memberName : '') || ctx.memberName?.(key) || jidUser(key) || 'عضو',
  ).slice(0, 60);
  const picture = await fetchProfilePicture(ctx, key);
  const params = levelupParams({
    avatar: picture || DEFAULT_WELCOME_AVATAR,
    name,
    level: stats.level,
    xp: stats.xp,
  });
  const media = await dazaiMediaFor(
    { cfg: ctx.cfg, env: ctx.env || process.env, fetchImpl: ctx.fetchImpl },
    '/api/levelup',
    params,
  );
  if (!media.ok) {
    return ctx.reply(errFrame(dazaiErrorText(media.error), 'ليفل'));
  }
  const caption = [
    `✨ ${name}`,
    `⭐ المستوى: ${formatNumber(stats.level)}`,
    `📈 الخبرة: ${formatNumber(stats.xp)} / ${formatNumber(stats.per)} (${stats.pct}%)`,
  ].join('\n');
  try {
    if (typeof ctx.sendImage !== 'function') return ctx.reply(caption);
    await ctx.sendImage(media.buffer, caption, media.contentType || 'image/png');
    return null;
  } catch {
    return ctx.reply(caption);
  }
}

export const levelupCommands = [
  {
    id: 'levelup',
    name: 'ليفل',
    aliases: ['لفل', 'levelup', 'level_up'],
    category: 'economy',
    description: 'بطاقة مستواك: صورتك مع مستواك وخبرتك',
    usage: '.ليفل | .ليفل @عضو | (رد على رسالة العضو)',
    async run(ctx) {
      return runLevelup(ctx);
    },
  },
];
