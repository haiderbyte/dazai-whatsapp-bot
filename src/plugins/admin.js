import { normalizeArabic, extractTargetJid, formatNumber, jidUser } from '../lib/text.js';
import { isGroupAdmin, sameUser } from '../lib/permissions.js';
import { normalizeToggle } from './ai.js';

const statusText = (on) => (on ? '✅ مفعّل' : '❌ متوقف');
const mention = (jid) => `@${jidUser(jid)}`;

const adminGuard = {
  groupOnly: true,
  adminOnly: true
};

export const adminCommands = [
  {
    id: 'welcome',
    name: 'ترحيب',
    aliases: ['الترحيب', 'welcome'],
    category: 'admin',
    description: 'تشغيل/إيقاف رسالة الترحيب وتعديل نصها',
    usage: '.ترحيب تشغيل | .ترحيب ايقاف | .ترحيب نص أهلًا {name}',
    ...adminGuard,
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const first = ctx.args[0];
      const rest = ctx.rest;
      if (!first) {
        return ctx.reply(`الترحيب: ${statusText(cur.welcome)}\nالنص: ${cur.welcomeText}`);
      }
      const word = normalizeArabic(first);
      if (word === 'نص' || word === 'النص') {
        const newText = rest.slice(first.length).trim();
        if (!newText) return ctx.reply('اكتب النص بعد كلمة «نص»، واستخدم {name} للإشارة إلى العضو.');
        ctx.groups.update(ctx.jid, { welcomeText: newText.slice(0, 300) });
        return ctx.reply('تم تحديث نص الترحيب ✅');
      }
      const toggle = normalizeToggle(first);
      if (toggle === null) {
        return ctx.reply(`الأوامر: ${ctx.cfg.prefixes[0]}ترحيب تشغيل / ايقاف / نص <النص>`);
      }
      ctx.groups.update(ctx.jid, { welcome: toggle });
      return ctx.reply(`الترحيب: ${statusText(toggle)}`);
    }
  },
  {
    id: 'antilink',
    name: 'منع_الروابط',
    aliases: ['مكافحة_الروابط', 'مكافحه_الروابط', 'منع الروابط', 'مكافحة الروابط', 'antilink'],
    category: 'admin',
    description: 'منع الأعضاء من إرسال الروابط',
    usage: '.منع_الروابط تشغيل | ايقاف | حذف | تحذير | طرد',
    ...adminGuard,
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const first = ctx.args[0];
      if (!first) {
        return ctx.reply(`منع الروابط: ${statusText(cur.antilink)}\nالإجراء: ${actionLabel(cur.antilinkAction)} (الحد ${cur.warnsToKick} تحذيرات)`);
      }
      const word = normalizeArabic(first);
      const actions = { حذف: 'delete', تحذير: 'warn', طرد: 'kick' };
      if (actions[word]) {
        ctx.groups.update(ctx.jid, { antilink: true, antilinkAction: actions[word] });
        return ctx.reply(`تم تفعيل منع الروابط بإجراء: ${actionLabel(actions[word])}`);
      }
      const toggle = normalizeToggle(first);
      if (toggle === null) return ctx.reply('الصيغة: .منع_الروابط تشغيل | ايقاف | حذف | تحذير | طرد');
      ctx.groups.update(ctx.jid, { antilink: toggle });
      return ctx.reply(`منع الروابط: ${statusText(toggle)}`);
    }
  },
  {
    id: 'revealDeleted',
    name: 'كشف_المحذوف',
    aliases: ['كشف_المحذوفات', 'كشف المحذوف', 'المحذوفات'],
    category: 'admin',
    description: 'إظهار الرسائل المحذوفة في المجموعة',
    usage: '.كشف_المحذوف تشغيل | ايقاف',
    ...adminGuard,
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const first = ctx.args[0];
      if (!first) return ctx.reply(`كشف المحذوف: ${statusText(cur.revealDeleted)}`);
      const toggle = normalizeToggle(first);
      if (toggle === null) return ctx.reply('الصيغة: .كشف_المحذوف تشغيل | ايقاف');
      ctx.groups.update(ctx.jid, { revealDeleted: toggle });
      return ctx.reply(`كشف المحذوف: ${statusText(toggle)}`);
    }
  },
  {
    id: 'lock',
    name: 'قفل',
    aliases: ['اقفال'],
    category: 'admin',
    description: 'قفل المجموعة (المشرفون فقط يرسلون)',
    usage: '.قفل',
    ...adminGuard,
    async run(ctx) {
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      try {
        await ctx.sock.groupSettingUpdate(ctx.jid, 'announcement');
        return ctx.reply('تم قفل المجموعة 🔒');
      } catch {
        return ctx.reply('تعذّر قفل المجموعة.');
      }
    }
  },
  {
    id: 'unlock',
    name: 'فتح',
    aliases: ['فتح_المجموعه'],
    category: 'admin',
    description: 'فتح المجموعة للجميع',
    usage: '.فتح',
    ...adminGuard,
    async run(ctx) {
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      try {
        await ctx.sock.groupSettingUpdate(ctx.jid, 'not_announcement');
        return ctx.reply('تم فتح المجموعة 🔓');
      } catch {
        return ctx.reply('تعذّر فتح المجموعة.');
      }
    }
  },
  {
    id: 'kick',
    name: 'طرد',
    aliases: ['اطرد', 'ازعج'],
    category: 'admin',
    description: 'طرد عضو (رد على رسالته أو اذكرِه)',
    usage: '.طرد @عضو',
    ...adminGuard,
    async run(ctx) {
      const target = extractTargetJid({
        mentioned: ctx.mentions,
        quotedParticipant: ctx.quotedParticipant,
        sender: ctx.sender
      });
      if (!target) return ctx.reply(`حدد مين تبغى تطرده: رد على رسالته أو اكتب ${ctx.cfg.prefixes[0]}طرد @عضو`);
      if (sameUser(target, ctx.sender)) return ctx.reply('ما تقدر تطرد نفسك.');
      if (ctx.metadata && isGroupAdmin(ctx.metadata, target)) {
        return ctx.reply('ما أقدر أطرد مشرفًا.');
      }
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      try {
        await ctx.sock.groupParticipantsUpdate(ctx.jid, [target], 'remove');
        return ctx.reply(`تم طرد ${mention(target)}.`);
      } catch {
        return ctx.reply('تعذّر طرد العضو.');
      }
    }
  },
  {
    id: 'resetwarns',
    name: 'تصفير_التحذيرات',
    aliases: ['مسح_التحذيرات'],
    category: 'admin',
    description: 'تصفير تحذيرات عضو',
    usage: '.تصفير_التحذيرات @عضو',
    ...adminGuard,
    async run(ctx) {
      const target = extractTargetJid({
        mentioned: ctx.mentions,
        quotedParticipant: ctx.quotedParticipant,
        sender: ctx.sender
      });
      if (!target) return ctx.reply('حدد العضو.');
      ctx.economy.resetWarns(ctx.jid, target);
      return ctx.reply(`تم تصفير تحذيرات ${mention(target)}.`);
    }
  }
];

export function actionLabel(action) {
  if (action === 'warn') return 'حذف + تحذير';
  if (action === 'kick') return 'حذف + تحذير ثم طرد عند تجاوز الحد';
  return 'حذف فقط';
}

export { formatNumber };
