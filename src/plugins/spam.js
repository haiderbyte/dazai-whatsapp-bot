/**
 * ملف: src/plugins/spam.js
 * الوظيفة: أمر «.سبام <نص|عدد>» (spam) لتكرار رسالة في المجموعة بحد أقصى 30
 *         رسالة وتأخير 500 ملّي بين الرسائل مع تنبيه الحماية من الحظر.
 */
import { frame } from '../lib/frames.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const SPAM_MAX = 30;
export const SPAM_DELAY_MS = 500;

export function parseSpamArgs(rest = '') {
  const raw = String(rest || '').trim();
  if (!raw) return { text: '', count: 5 };
  const parts = raw.split(/\s+/);
  const last = parts[parts.length - 1];
  const n = Number(String(last).replace(/[^\d]/g, ''));
  if (parts.length > 1 && Number.isInteger(n) && n > 0) {
    return { text: parts.slice(0, -1).join(' '), count: Math.min(SPAM_MAX, n) };
  }
  return { text: raw, count: 5 };
}

export const spamCommands = [
  {
    id: 'spam',
    name: 'سبام',
    aliases: ['spam'],
    category: 'admin',
    description: 'تكرار رسالة في المجموعة (حد أقصى 30 مع تأخير)',
    usage: '.سبام <نص> <عدد>',
    groupOnly: true,
    adminOnly: true,
    async run(ctx) {
      const { text, count } = parseSpamArgs(ctx.rest);
      if (!text) {
        return ctx.reply(frame('📨 سبام', [
          'الاستخدام: .سبام <النص> <العدد>',
          `الحد الأقصى: ${SPAM_MAX} رسالة، وتأخير ${SPAM_DELAY_MS} ملّي بين كل رسالة.`,
          'تنبيه: الاستخدام الزائد قد يسبب حظر الرقم من واتساب.'
        ]));
      }
      await ctx.reply(`📨 سيتم إرسال «${text}» ${count} مرة (تأخير ${SPAM_DELAY_MS} ملّي للحماية من الحظر).`);
      for (let i = 0; i < count; i += 1) {
        await ctx.outbound.sendText(ctx.jid, text, {});
        if (i < count - 1) await sleep(SPAM_DELAY_MS);
      }
      return null;
    }
  }
];
