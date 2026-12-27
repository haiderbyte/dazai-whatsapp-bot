/**
 * ملف: src/plugins/groupinfo.js
 * الوظيفة: أمر «.معلومات_المجموعه» (1.10.16) — اسم المجموعة ووصفها والمالك
 *         والمشرفون والأعضاء، مع صورة المجموعة (أو صورة القائمة الافتراضية).
 *         الجديد: المشرفون/المالك الذين معرّفهم @lid بلا رقم هاتف يُحوَّل
 *         lidهم إلى رقم عبر خريطة Baileys 7 (lid-resolver) فيُعرض @رقم
 *         ويظهر اسمهم في واتساب بدل رقم LID خام؛ ومن ما ينحول يبقى باسمه.
 */
import { frame, kv } from '../lib/frames.js';
import { jidUser } from '../lib/text.js';
import { sameUser } from '../lib/permissions.js';
import { createMemberDirectory } from '../lib/members.js';
import { loadMenuImage } from '../lib/menu-image.js';
import { resolveLidsToPns, normalizePnJid } from '../lib/lid-resolver.js';

const adminGuard = {
  groupOnly: true,
  adminOnly: true
};

/** دليل الأعضاء الموحّد من ctx أو من بيانات المجموعة */
function membersOf(ctx) {
  if (ctx?.members?.all) return ctx.members;
  return createMemberDirectory({ metadata: ctx?.metadata });
}

/** يرسل رسالة مع صورة المجموعة (أو صورة القائمة الافتراضية عند غيابها) */
async function sendWithGroupImage(ctx, text, mentions = []) {
  const body = String(text || '');
  const opts = { quoted: ctx.msg, mentions };
  const url = typeof ctx.groupPictureUrl === 'function' ? await ctx.groupPictureUrl() : '';
  if (url && typeof ctx.outbound?.send === 'function') {
    try {
      await ctx.outbound.send(ctx.jid, { image: { url }, caption: body.slice(0, 1000) }, opts);
      return null;
    } catch {
      // نجرب الصورة الافتراضية
    }
  }
  const image = ctx.cfg ? loadMenuImage(ctx.cfg) : null;
  if (image?.buffer && typeof ctx.outbound?.sendImage === 'function') {
    try {
      await ctx.outbound.sendImage(ctx.jid, image.buffer, body.slice(0, 1000), image.mimetype || 'image/jpeg', opts);
      return null;
    } catch {
      // نجرب النص
    }
  }
  return ctx.reply(body, { mentions });
}

export const groupInfoCommand = {
  id: 'groupInfo',
  name: 'مجموعه',
  aliases: ['معلومات_المجموعه', 'معلومات_المجموعة', 'معلومات المجموعة', 'groupinfo', 'infogroup'],
  category: 'admin',
  description: 'اسم المجموعة ووصفها والمالك والمشرفون والأعضاء',
  usage: '.معلومات_المجموعه',
  ...adminGuard,
  async run(ctx) {
    const m = ctx.metadata || {};
    const members = membersOf(ctx);
    const allMembers = members.all();
    const adminRecords = allMembers.filter((p) => p.isAdmin);
    const ownerEntry =
      allMembers.find((p) => p.admin === 'superadmin') ||
      allMembers.find(
        (p) => sameUser(p.phone || p.key, m.owner || '') || (m.ownerPn && sameUser(p.phone || p.key, m.ownerPn))
      ) ||
      (m.owner ? members.resolve(m.owner) : null);
    // 1.10.16: المشرفون/المالك بلا رقم هاتف (@lid فقط) نحوّل lidهم إلى رقم عبر Baileys
    const lidTargets = [...adminRecords, ...(ownerEntry ? [ownerEntry] : [])]
      .filter((r) => !r.phone && r.lid)
      .map((r) => r.lid);
    const lidMap = lidTargets.length ? await resolveLidsToPns(lidTargets, ctx.sock) : null;
    const mentionWithPn = (record) => {
      const base = members.mentionOf(record.key || record.jid);
      if (record.phone || base.text.startsWith('@')) return base;
      const pn = normalizePnJid(lidMap?.get?.(record.lid) || lidMap?.get?.(String(record.lid || '').toLowerCase()));
      if (!pn) return base;
      return { text: `@${jidUser(pn)}`, jids: [pn], key: record.key || record.jid };
    };
    const mmOwner = ownerEntry ? mentionWithPn(ownerEntry) : null;
    const adminMentions = [];
    const adminTexts = [];
    for (const a of adminRecords) {
      const mm = mentionWithPn(a);
      adminTexts.push(mm.text);
      for (const j of mm.jids) adminMentions.push(j);
    }
    const lines = [
      kv('الاسم', m.subject || 'بدون اسم'),
      kv('الوصف', String(m.desc || 'لا يوجد').slice(0, 200)),
      kv('الأعضاء', `${allMembers.length}`),
      kv('المشرفون', `${adminRecords.length}`),
      mmOwner ? kv('المالك', mmOwner.text) : null,
      adminTexts.length ? `المشرفون: ${adminTexts.join(' ')}` : null
    ].filter(Boolean);
    const mentions = [...new Set([...(mmOwner?.jids || []), ...adminMentions])];
    return sendWithGroupImage(ctx, frame('📊 معلومات المجموعة', lines), mentions);
  }
};
