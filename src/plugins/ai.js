import { normalizeArabic, truncate } from '../lib/text.js';
import { extractMessageText } from '../lib/safety.js';
import {
  AIError,
  buildChatSystemPrompt,
  buildSummarizePrompt,
  buildTranslatePrompt
} from '../lib/ai.js';

function humanError(err) {
  const code = err instanceof AIError ? err.code : err?.code || 'unknown';
  switch (code) {
    case 'ai_disabled':
      return 'خدمة الذكاء غير مفعّلة حاليًا.';
    case 'unauthorized':
      return 'مفتاح خدمة الذكاء مرفوض، تأكد من إعداداته.';
    case 'timeout':
      return 'خدمة الذكاء تأخرت، جرب بعد شوي.';
    case 'network':
      return 'ما قدرت أوصل لخدمة الذكاء، جرب بعد شوي.';
    case 'image_not_configured':
      return err.message;
    case 'not_found':
      return 'ما لقيت نتائج لهذا البحث.';
    case 'empty':
      return 'ما طلع رد من خدمة الذكاء.';
    default:
      return 'خدمة الذكاء ردت بخطأ، جرب لاحقًا.';
  }
}

function aiLimit(ctx) {
  const res = ctx.aiLimiter.check(ctx.sender);
  if (!res.allowed) {
    const mins = Math.ceil(res.retryAfterMs / 60000);
    ctx.reply(`وصلت حد استخدام الذكاء مؤقتًا. جرب بعد ${Math.max(1, mins)} دقيقة.`);
    return false;
  }
  return true;
}

function getReplySource(ctx) {
  if (ctx.rest) return ctx.rest;
  if (ctx.quoted) {
    const t = extractMessageText(ctx.quoted);
    if (t) return t;
  }
  return '';
}

export const aiCommands = [
  {
    id: 'ask',
    name: 'ذكاء',
    aliases: ['اسال', 'اسال_الذكاء', 'chat'],
    category: 'ai',
    description: 'اسأل الذكاء الاصطناعي أي سؤال',
    usage: '.ذكاء اكتب سؤالك',
    async run(ctx) {
      if (!ctx.ai.enabled) return ctx.reply(humanError(new AIError('ai_disabled')));
      if (!ctx.rest) return ctx.reply(`اكتب سؤالك بعد الأمر، مثال: ${ctx.cfg.prefixes[0]}ذكاء وش أفضل وقت للمذاكرة؟`);
      if (!aiLimit(ctx)) return;
      await ctx.outbound.typing(ctx.jid);
      try {
        const history = ctx.runtime.aiHistory.get(ctx.historyKey) || [];
        const messages = [
          { role: 'system', content: buildChatSystemPrompt(ctx.cfg.botName) },
          ...history,
          { role: 'user', content: ctx.rest }
        ];
        const answer = await ctx.ai.chat(messages, {});
        const maxKeep = Math.max(0, ctx.cfg.ai.historyTurns) * 2;
        if (maxKeep > 0) {
          const next = [...history, { role: 'user', content: ctx.rest }, { role: 'assistant', content: answer }].slice(
            -maxKeep
          );
          ctx.runtime.aiHistory.set(ctx.historyKey, next);
        }
        return ctx.reply(truncate(answer, ctx.cfg.limits.maxMessageLength));
      } catch (err) {
        ctx.logger.warn({ err: err?.message }, 'فشل أمر الذكاء');
        return ctx.reply(humanError(err));
      }
    }
  },
  {
    id: 'summarize',
    name: 'تلخيص',
    aliases: ['لخص', 'خلاصه'],
    category: 'ai',
    description: 'لخّص نصًا (رد على رسالة أو اكتب بعد الأمر)',
    usage: '.تلخيص (رد على رسالة)',
    async run(ctx) {
      if (!ctx.ai.enabled) return ctx.reply(humanError(new AIError('ai_disabled')));
      const source = getReplySource(ctx);
      if (!source) return ctx.reply('اكتب النص المطلوب تلخيصه، أو رد على رسالة بها نص.');
      if (!aiLimit(ctx)) return;
      await ctx.outbound.typing(ctx.jid);
      try {
        const out = await ctx.ai.chat(buildSummarizePrompt(source), {});
        return ctx.reply(truncate(out, ctx.cfg.limits.maxMessageLength));
      } catch (err) {
        ctx.logger.warn({ err: err?.message }, 'فشل التلخيص');
        return ctx.reply(humanError(err));
      }
    }
  },
  {
    id: 'translate',
    name: 'ترجمه',
    aliases: ['ترجم', 'ترجمة'],
    category: 'ai',
    description: 'ترجمة نص (عربي ↔ إنجليزي)',
    usage: '.ترجمه النص',
    async run(ctx) {
      if (!ctx.ai.enabled) return ctx.reply(humanError(new AIError('ai_disabled')));
      const source = getReplySource(ctx);
      if (!source) return ctx.reply('اكتب النص المطلوب ترجمته، أو رد على رسالة.');
      if (!aiLimit(ctx)) return;
      await ctx.outbound.typing(ctx.jid);
      try {
        const out = await ctx.ai.chat(buildTranslatePrompt(source), {});
        return ctx.reply(truncate(out, ctx.cfg.limits.maxMessageLength));
      } catch (err) {
        ctx.logger.warn({ err: err?.message }, 'فشل الترجمة');
        return ctx.reply(humanError(err));
      }
    }
  },
  {
    id: 'wiki',
    name: 'بحث',
    aliases: ['ويكيبيديا', 'ابحث'],
    category: 'ai',
    description: 'بحث سريع من ويكيبيديا',
    usage: '.بحث موضوع',
    async run(ctx) {
      if (!ctx.rest) return ctx.reply(`اكتب وش تبي تبحث عنه، مثال: ${ctx.cfg.prefixes[0]}بحث صنعاء القديمة`);
      try {
        const r = await ctx.ai.wikiSearch(ctx.rest);
        return ctx.reply(`${truncate(r.extract, 1500)}\n\nالمصدر: ${r.url}`);
      } catch (err) {
        return ctx.reply(humanError(err));
      }
    }
  },
  {
    id: 'transcribe',
    name: 'تفريغ',
    aliases: ['صوت_لنص', 'فرغ'],
    category: 'ai',
    description: 'حوّل رسالة صوتية إلى نص (رد على رسالة صوتية بالأمر)',
    usage: '.تفريغ (رد على رسالة صوتية)',
    async run(ctx) {
      if (!ctx.ai.enabled) return ctx.reply(humanError(new AIError('ai_disabled')));
      const hasQuotedAudio = Boolean(ctx.quoted?.audioMessage);
      const hasCurrentAudio = Boolean(ctx.msg?.message?.audioMessage);
      if (!hasQuotedAudio && !hasCurrentAudio) {
        return ctx.reply(`رد على رسالة صوتية واكتب ${ctx.cfg.prefixes[0]}تفريغ.`);
      }
      if (!aiLimit(ctx)) return;
      await ctx.outbound.typing(ctx.jid);
      try {
        const media = await ctx.downloadMedia(hasQuotedAudio ? 'quoted' : 'current');
        if (!media) return ctx.reply('تعذّر تنزيل الصوت.');
        if (media.tooBig) return ctx.reply('الملف الصوتي كبير جدًا.');
        const text = await ctx.ai.transcribe(media.buffer);
        return ctx.reply(`📝 *النص:*\n${truncate(text, ctx.cfg.limits.maxMessageLength)}`);
      } catch (err) {
        ctx.logger.warn({ err: err?.message }, 'فشل التفريغ');
        return ctx.reply(humanError(err));
      }
    }
  },
  {
    id: 'edit',
    name: 'فوتوشوب',
    aliases: ['تعديل', 'عدل_صوره'],
    category: 'ai',
    description: 'عدّل صورة بوصف نصي (رد على صورة بالأمر مع الوصف)',
    usage: '.فوتوشوب اجعلها مبتسمة',
    async run(ctx) {
      const hasQuotedImage = Boolean(ctx.quoted?.imageMessage);
      const hasCurrentImage = Boolean(ctx.msg?.message?.imageMessage);
      if (!hasQuotedImage && !hasCurrentImage) {
        return ctx.reply(`رد على صورة واكتب ${ctx.cfg.prefixes[0]}فوتوشوب <الوصف> — أو أرسل الصورة مع تعليق الأمر.`);
      }
      if (!ctx.rest) return ctx.reply('اكتب وصف التعديل بعد الأمر، مثل: اجعله يضحك.');
      if (!aiLimit(ctx)) return;
      await ctx.outbound.typing(ctx.jid);
      try {
        const media = await ctx.downloadMedia(hasQuotedImage ? 'quoted' : 'current');
        if (!media) return ctx.reply('تعذّر تنزيل الصورة.');
        if (media.tooBig) return ctx.reply('الصورة كبيرة جدًا (الحد الأقصى 15 ميجا تقريبًا).');
        const out = await ctx.ai.editImage(media.buffer, ctx.rest);
        await ctx.outbound.sendImage(
          ctx.jid,
          out,
          `النتيجة: ${truncate(ctx.rest, 200)}`,
          'image/png',
          { quoted: ctx.msg }
        );
        return null;
      } catch (err) {
        ctx.logger.warn({ err: err?.message }, 'فشل تعديل الصورة');
        return ctx.reply(humanError(err));
      }
    }
  }
];

export function normalizeToggle(word) {
  const w = normalizeArabic(word || '');
  if (['تشغيل', 'شغل', 'فعل', 'on', 'true', '1'].includes(w)) return true;
  if (['ايقاف', 'وقف', 'اطفاء', 'عطل', 'off', 'false', '0'].includes(w)) return false;
  return null;
}
