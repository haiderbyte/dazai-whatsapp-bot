/**
 * ملف: src/plugins/ai.js
 * الوظيفة: أوامر الذكاء الاصطناعي: دردشة، تلخيص، ترجمة، بحث (ويكيبيديا ثم
 *         بحث ويب احتياطي)، تفريغ صوتي، تعديل الصور «فوتوشوب»، توليد صور
 *         «رسم»، وتحويل النص إلى صوت «صوت». كل الردود بإطارات البوت.
 * ملاحظة أمان: مخرجات الذكاء تُعرض كنص فقط ولا تُنفَّذ كأوامر.
 * 1.10.22: «.دزاري» نسخة من «.ذكاء» بنفس مسار الذكاء لكن برد نص عادي بلا أزرار
 *               وبشخصية دازاي (DAZARI_PERSONA) — و«.ذكاء» باقٍ كما هو.
 * إضافة 1.10.7: «.ترجمه/.ترجم» و«.بحث/.ويكي» على Dazai API أولًا، مع
 *               الرجوع لخدمة الذكاء عند غياب المفتاح أو الفشل.
 */

import { errFrame } from '../lib/frames.js';
import { normalizeArabic, truncate } from '../lib/text.js';
import { extractMessageText } from '../lib/safety.js';
import { AIError, detectArabic, buildChatSystemPrompt, buildSummarizePrompt } from '../lib/ai.js';
import { dazaiErrorText, dazaiGetFor, hasDazaiKey, missingKeyMessage, notifyMissingKey } from '../lib/dazai-api.js';

/** يترجم رموز أخطاء خدمة الذكاء إلى رسائل عربية واضحة */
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
    case 'providers_disabled':
      return 'المزوّدات الاحتياطية متوقفة في الإعدادات.';
    case 'tts_not_configured':
      return 'توليد الصوت غير مفعّل حاليًا.';
    case 'tts_failed':
      return 'تعذّر توليد الصوت، جرب بعد شوي.';
    case 'download_failed':
      return 'تعذّر تنزيل الرابط، جرب رابطًا آخر أو بعد شوي.';
    case 'download_unavailable':
      return err?.message || 'تنزيل الوسائط غير متاح حاليًا.';
    case 'bad_input':
      return err?.message || 'المدخل غير صالح.';
    default:
      return 'خدمة الذكاء ردت بخطأ، جرب لاحقًا.';
  }
}

/** يفحص حد استخدام الذكاء ويخبر العضو عند تجاوزه */
function aiLimit(ctx) {
  const res = ctx.aiLimiter.check(ctx.sender);
  if (!res.allowed) {
    const mins = Math.ceil(res.retryAfterMs / 60000);
    ctx.reply(`وصلت حد استخدام الذكاء مؤقتًا. جرب بعد ${Math.max(1, mins)} دقيقة.`);
    return false;
  }
  return true;
}

/** يجلب نص المصدر من الأمر أو من الرسالة المردود عليها */
function getReplySource(ctx) {
  if (ctx.rest) return ctx.rest;
  if (ctx.quoted) {
    const t = extractMessageText(ctx.quoted);
    if (t) return t;
  }
  return '';
}

/** يقرأ وسيطًا اختياريًا من أول الأمر (لغة/نوع) ويعيد النص الباقي */
function splitOptionArg(ctx, isOption) {
  const first = String(ctx.args?.[0] || '').trim();
  if (first && isOption(first)) {
    const rest = ctx.args.slice(1).join(' ').trim();
    const quotedText = ctx.quoted ? extractMessageText(ctx.quoted) : '';
    const option = first.toLowerCase();
    if (rest || quotedText) return { option, text: rest || quotedText };
  }
  return { option: null, text: '' };
}

/**
 * يبني رسالة النظام للذكاء: تعليمات البوت + شخصية المالك (إن وُجدت).
 * الشخصية تُحدَّد بأمر «.شخصيه» وتُحفظ في config.json.
 */
function systemPrompt(ctx) {
  const base = buildChatSystemPrompt(ctx.cfg.botName);
  const persona = String(ctx.cfg.personality || '').trim().slice(0, 300);
  if (!persona) return base;
  return `${base} شخصيتك المطلوبة من المالك: ${persona}. التزم بها ما لم تخالف التعليمات السابقة.`;
}

/** شخصية أمر «.دزاري»: تُمرَّر كما هي كرسالة نظام بدل تعليمات البوت الافتراضية */
const DAZARI_PERSONA =
  'أنت تُجسّد شخصية دازاي من سلسلة «Bungo Stray Dogs» بأسلوب ساخر، هادئ، وذكي. أجب على جميع الأسئلة بلباقة وحسّ فكاهي، مع إشارات خفيفة للطابع الغامض والمتقلب الذي يميز الشخصية، دون تقليد جملها حرفيًا أو الخوض في الشغب أو الانتحار. حافظ دائمًا على إيقاع طبيعي وواثق، واستخدم نبرة لاذعة خفيفة بدل التنظير المباشر. اجعل إجاباتك مختصرة قدر الإمكان، ما لم يطلب المستخدم شرحًا مفصلًا. لا تتجاوز حدود السلامة، ولا تدّعِ معرفتك بالأعمال غير الموجودة.';

/** يحفظ آخر جواب ذكاء لكل محادثة (تستخدمه أزرار المتابعة: اختصر/ترجم/اسمعها) */
function rememberAnswer(ctx, answer) {
  const text = String(answer ?? '').slice(0, 1800);
  if (!text) return;
  const runtime = ctx.runtime;
  if (!runtime) return;
  if (!(runtime.lastAi instanceof Map)) runtime.lastAi = new Map();
  runtime.lastAi.set(ctx.historyKey, text);
}

export const aiCommands = [
  {
    id: 'ask',
    name: 'ذكاء',
    aliases: ['اسال', 'اسال_الذكاء', 'chat', 'ai'],
    category: 'ai',
    description: 'اسأل الذكاء الاصطناعي أي سؤال',
    usage: '.ذكاء اكتب سؤالك',
    async run(ctx) {
      if (!ctx.ai.enabled) return ctx.reply(errFrame(humanError(new AIError('ai_disabled'))));
      if (!ctx.rest) return ctx.reply(`اكتب سؤالك بعد الأمر، مثال: \`${ctx.cfg.prefixes[0]}ذكاء وش أفضل وقت للمذاكرة؟\``);
      if (!aiLimit(ctx)) return;
      await ctx.outbound.typing(ctx.jid);
      try {
        const history = ctx.runtime.aiHistory.get(ctx.historyKey) || [];
        const messages = [
          { role: 'system', content: systemPrompt(ctx) },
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
        rememberAnswer(ctx, answer);
        return ctx.panel('🤖 رد الذكاء', [truncate(answer, ctx.cfg.limits.maxMessageLength)], {
          footer: 'وش تبي بعد؟',
          buttons: [
            { id: 'ai:summarize', text: '🚀 اختصار' },
            { id: 'ai:translate', text: '🌐 ترجم' },
            { id: 'ai:voice', text: '🔊 اسمعها' },
            { id: 'ai:again', text: '✨ سؤال جديد' }
          ]
        });
      } catch (err) {
        ctx.logger.warn({ err: err?.message }, 'فشل أمر الذكاء');
        return ctx.reply(errFrame(humanError(err)));
      }
    }
  },
  {
    id: 'dazari',
    name: 'دزاري',
    aliases: ['dazari'],
    category: 'ai',
    description: 'اسأل شخصية دازاي — رد نص عادي بلا أزرار',
    usage: '.دزاري اكتب سؤالك',
    async run(ctx) {
      if (!ctx.ai.enabled) return ctx.reply(errFrame(humanError(new AIError('ai_disabled'))));
      if (!ctx.rest) return ctx.reply(`اكتب سؤالك بعد الأمر، مثال: \`${ctx.cfg.prefixes[0]}دزاري وش أفضل وقت للمذاكرة؟\``);
      if (!aiLimit(ctx)) return;
      await ctx.outbound.typing(ctx.jid);
      try {
        const history = ctx.runtime.aiHistory.get(ctx.historyKey) || [];
        const messages = [
          { role: 'system', content: DAZARI_PERSONA },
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
        rememberAnswer(ctx, answer);
        // رد نص عادي فقط بلا أزرار أو قوائم (طلب المالك)
        return ctx.reply(truncate(answer, ctx.cfg.limits.maxMessageLength));
      } catch (err) {
        ctx.logger.warn({ err: err?.message }, 'فشل أمر دزاري');
        return ctx.reply(errFrame(humanError(err)));
      }
    }
  },
  {
    id: 'summarize',
    name: 'تلخيص',
    aliases: ['لخص', 'خلاصه', 'summarize'],
    category: 'ai',
    description: 'لخّص نصًا (رد على رسالة أو اكتب بعد الأمر)',
    usage: '.تلخيص (رد على رسالة)',
    async run(ctx) {
      if (!ctx.ai.enabled) return ctx.reply(errFrame(humanError(new AIError('ai_disabled'))));
      const source = getReplySource(ctx);
      if (!source) return ctx.reply('اكتب النص المطلوب تلخيصه، أو رد على رسالة بها نص.');
      if (!aiLimit(ctx)) return;
      await ctx.outbound.typing(ctx.jid);
      try {
        const out = await ctx.ai.chat(buildSummarizePrompt(source), {});
        rememberAnswer(ctx, out);
        return ctx.panel('📝 الملخص', [truncate(out, ctx.cfg.limits.maxMessageLength)], {
          buttons: [
            { id: 'ai:translate', text: '🌐 ترجم' },
            { id: 'ai:voice', text: '🔊 اسمعها' },
            { id: 'ai:again', text: '✨ سؤال جديد' }
          ]
        });
      } catch (err) {
        ctx.logger.warn({ err: err?.message }, 'فشل التلخيص');
        return ctx.reply(errFrame(humanError(err)));
      }
    }
  },
  {
    id: 'translate',
    name: 'ترجمه',
    aliases: ['ترجم', 'ترجمة', 'translate'],
    category: 'ai',
    description: 'ترجمة نص (عربي ↔ إنجليزي، أو إلى لغة تحددها مثل .ترجمه en)',
    usage: '.ترجمه النص | .ترجمه en النص',
    async run(ctx) {
      const { option, text } = splitOptionArg(ctx, (w) => /^[a-z]{2}$/i.test(w));
      const source = option ? text : getReplySource(ctx);
      if (!source) return ctx.reply('اكتب النص المطلوب ترجمته، أو رد على رسالة.');
      const target = option || (detectArabic(source) ? 'en' : 'ar');
      let apiErr = null;
      // 1.10.7: Dazai API أولًا
      if (hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        const res = await dazaiGetFor(ctx, '/api/translate', { text: source, to: target });
        if (res.ok && typeof res.data?.translatedText === 'string' && res.data.translatedText) {
          const out = res.data.translatedText;
          rememberAnswer(ctx, out);
          return ctx.panel('🌐 الترجمة', [truncate(out, ctx.cfg.limits?.maxMessageLength || 3500)], {
            buttons: [
              { id: 'ai:voice', text: '🔊 اسمعها' },
              { id: 'ai:summarize', text: '🚀 اختصار' },
              { id: 'ai:again', text: '✨ سؤال جديد' }
            ]
          });
        }
        apiErr = res.error;
        ctx.logger?.warn?.({ err: apiErr?.message }, 'فشل ترجمة Dazai API، نجرب خدمة الذكاء');
      } else if (ctx.ai.enabled) {
        await notifyMissingKey(ctx);
      }
      if (!ctx.ai.enabled) {
        if (apiErr) return ctx.reply(errFrame(dazaiErrorText(apiErr)));
        if (!hasDazaiKey(ctx.cfg, ctx.env || process.env)) return ctx.reply(errFrame(missingKeyMessage()));
        return ctx.reply(errFrame(humanError(new AIError('ai_disabled'))));
      }
      if (!aiLimit(ctx)) return;
      await ctx.outbound.typing(ctx.jid);
      try {
        const out = await ctx.ai.translate(source, option ? { to: option } : {});
        rememberAnswer(ctx, out);
        return ctx.panel('🌐 الترجمة', [truncate(out, ctx.cfg.limits.maxMessageLength)], {
          buttons: [
            { id: 'ai:voice', text: '🔊 اسمعها' },
            { id: 'ai:summarize', text: '🚀 اختصار' },
            { id: 'ai:again', text: '✨ سؤال جديد' }
          ]
        });
      } catch (err) {
        ctx.logger.warn({ err: err?.message }, 'فشل الترجمة');
        return ctx.reply(errFrame(humanError(err)));
      }
    }
  },
  {
    id: 'wiki',
    name: 'بحث',
    aliases: ['ويكيبيديا', 'ابحث', 'ويكي', 'wiki'],
    category: 'ai',
    description: 'بحث سريع من ويكيبيديا',
    usage: '.بحث موضوع | .ويكي موضوع',
    async run(ctx) {
      if (!ctx.rest) return ctx.reply(`اكتب وش تبي تبحث عنه، مثال: \`${ctx.cfg.prefixes[0]}بحث صنعاء القديمة\``);
      let apiErr = null;
      // 1.10.7: Dazai API أولًا
      if (hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        const res = await dazaiGetFor(ctx, '/api/wiki', { q: ctx.rest });
        if (res.ok && res.data?.extract) {
          const r = res.data;
          rememberAnswer(ctx, r.extract || '');
          return ctx.panel('🔎 نتيجة البحث', [truncate(r.extract, 1400), `المصدر: ${r.url || r.title || ''}`], {
            buttons: [
              { id: 'ai:summarize', text: '🚀 اختصار' },
              { id: 'ai:translate', text: '🌐 ترجم' },
              { id: 'ai:again', text: '✨ سؤال جديد' }
            ]
          });
        }
        apiErr = res.error;
        ctx.logger?.warn?.({ err: apiErr?.message }, 'فشل بحث Dazai API، نجرب ويكيبيديا مباشرة');
      } else {
        await notifyMissingKey(ctx);
      }
      try {
        const r = await ctx.ai.wikiSearch(ctx.rest);
        rememberAnswer(ctx, r.extract || '');
        return ctx.panel('🔎 نتيجة البحث', [truncate(r.extract, 1400), `المصدر: ${r.url}`], {
          buttons: [
            { id: 'ai:summarize', text: '🚀 اختصار' },
            { id: 'ai:translate', text: '🌐 ترجم' },
            { id: 'ai:again', text: '✨ سؤال جديد' }
          ]
        });
      } catch (err) {
        return ctx.reply(errFrame(apiErr ? dazaiErrorText(apiErr) : humanError(err)));
      }
    }
  },
  {
    id: 'transcribe',
    name: 'تفريغ',
    aliases: ['صوت_لنص', 'فرغ', 'transcribe'],
    category: 'ai',
    description: 'حوّل رسالة صوتية إلى نص (رد على رسالة صوتية بالأمر)',
    usage: '.تفريغ (رد على رسالة صوتية)',
    async run(ctx) {
      if (!ctx.ai.enabled) return ctx.reply(errFrame(humanError(new AIError('ai_disabled'))));
      const hasQuotedAudio = Boolean(ctx.quoted?.audioMessage);
      const hasCurrentAudio = Boolean(ctx.msg?.message?.audioMessage);
      if (!hasQuotedAudio && !hasCurrentAudio) {
        return ctx.reply(`رد على رسالة صوتية واكتب \`${ctx.cfg.prefixes[0]}تفريغ\`.`);
      }
      if (!aiLimit(ctx)) return;
      await ctx.outbound.typing(ctx.jid);
      try {
        const media = await ctx.downloadMedia(hasQuotedAudio ? 'quoted' : 'current');
        if (!media) return ctx.reply('تعذّر تنزيل الصوت.');
        if (media.tooBig) return ctx.reply('الملف الصوتي كبير جدًا.');
        const text = await ctx.ai.transcribe(media.buffer);
        rememberAnswer(ctx, text);
        return ctx.panel('📝 النص', [truncate(text, ctx.cfg.limits.maxMessageLength)], {
          buttons: [
            { id: 'ai:summarize', text: '🚀 اختصار' },
            { id: 'ai:translate', text: '🌐 ترجم' }
          ]
        });
      } catch (err) {
        ctx.logger.warn({ err: err?.message }, 'فشل التفريغ');
        return ctx.reply(errFrame(humanError(err)));
      }
    }
  },
  {
    id: 'edit',
    name: 'فوتوشوب',
    aliases: ['تعديل', 'عدل_صوره', 'edit'],
    category: 'ai',
    description: 'عدّل صورة بوصف نصي (رد على صورة بالأمر مع الوصف)',
    usage: '.فوتوشوب اجعلها مبتسمة',
    async run(ctx) {
      const hasQuotedImage = Boolean(ctx.quoted?.imageMessage);
      const hasCurrentImage = Boolean(ctx.msg?.message?.imageMessage);
      if (!hasQuotedImage && !hasCurrentImage) {
        return ctx.reply(
          `رد على صورة واكتب \`${ctx.cfg.prefixes[0]}فوتوشوب <الوصف>\` — أو أرسل الصورة مع تعليق الأمر.`
        );
      }
      if (!ctx.rest) return ctx.reply('اكتب وصف التعديل بعد الأمر، مثل: اجعله يضحك.');
      if (!aiLimit(ctx)) return;
      await ctx.outbound.typing(ctx.jid);
      try {
        const media = await ctx.downloadMedia(hasQuotedImage ? 'quoted' : 'current');
        if (!media) return ctx.reply('تعذّر تنزيل الصورة.');
        if (media.tooBig) return ctx.reply('الصورة كبيرة جدًا (الحد الأقصى 15 ميجا تقريبًا).');
        const out = await ctx.ai.editImage(media.buffer, ctx.rest);
        await ctx.outbound.sendImage(ctx.jid, out, `النتيجة: ${truncate(ctx.rest, 200)}`, 'image/png', {
          quoted: ctx.msg
        });
        return null;
      } catch (err) {
        ctx.logger.warn({ err: err?.message }, 'فشل تعديل الصورة');
        return ctx.reply(errFrame(humanError(err)));
      }
    }
  },
  {
    id: 'draw',
    name: 'رسم',
    aliases: ['رسمه', 'توليد_صوره', 'صوره_بالذكاء', 'dalle', 'draw'],
    category: 'ai',
    description: 'ولّد صورة جديدة من وصف نصي (يتطلب مفاتيح Cloudflare أو OpenAI)',
    usage: '.رسم قطة فضائية فوق صنعاء',
    async run(ctx) {
      if (!ctx.rest) {
        return ctx.reply(`اكتب وصف الصورة بعد الأمر، مثال: \`${ctx.cfg.prefixes[0]}رسم قطة فضائية فوق صنعاء\``);
      }
      if (!aiLimit(ctx)) return;
      await ctx.outbound.typing(ctx.jid);
      try {
        const out = await ctx.ai.generateImage(ctx.rest);
        await ctx.outbound.sendImage(ctx.jid, out.buffer, `🎨 ${truncate(ctx.rest, 200)}`, out.mime || 'image/png', {
          quoted: ctx.msg
        });
        return null;
      } catch (err) {
        ctx.logger.warn({ err: err?.message }, 'فشل توليد الصورة');
        return ctx.reply(errFrame(humanError(err)));
      }
    }
  },
  {
    id: 'tts',
    name: 'صوت',
    aliases: ['نطق', 'كلم_بصوت', 'صوت_للنص', 'tts', 'speak'],
    category: 'ai',
    description: 'يحوّل النص إلى رسالة صوتية (عربي/إنجليزي…)',
    usage: '.صوت مرحبا بالجميع | .صوت en hello',
    async run(ctx) {
      const { option, text } = splitOptionArg(ctx, (w) => /^[a-z]{2}$/i.test(w));
      const source = option ? text : getReplySource(ctx);
      if (!source) return ctx.reply(`اكتب النص بعد الأمر، مثال: \`${ctx.cfg.prefixes[0]}صوت مرحبا بالجميع\``);
      if (!aiLimit(ctx)) return;
      await ctx.outbound.typing(ctx.jid);
      try {
        const out = await ctx.ai.tts(source, option ? { lang: option } : {});
        await ctx.outbound.send(
          ctx.jid,
          { audio: out.buffer, mimetype: out.mime || 'audio/mpeg', ptt: true },
          { quoted: ctx.msg }
        );
        return null;
      } catch (err) {
        ctx.logger.warn({ err: err?.message }, 'فشل توليد الصوت');
        return ctx.reply(errFrame(humanError(err)));
      }
    }
  }
];

/** يقرأ كلمات التشغيل/الإيقاف العربية والإنجليزية */
export function normalizeToggle(word) {
  const w = normalizeArabic(word || '');
  if (['تشغيل', 'شغل', 'فعل', 'on', 'true', '1'].includes(w)) return true;
  if (['ايقاف', 'وقف', 'اطفاء', 'عطل', 'off', 'false', '0'].includes(w)) return false;
  return null;
}
