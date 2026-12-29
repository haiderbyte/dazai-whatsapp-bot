
/**
 * ملف: src/plugins/stellar-media.js
 * الوظيفة: أوامر Stellar (عبر Dazai API: https://dazai-api.vercel.app).
 *          أسماء قصيرة بلا همزات:
 *          «.برات» فيديو برات، «.دمج» دمج إيموجيين، «.سكرين» لقطة موقع،
 *          «.كلم» رسالة صوتية، «.غنا» عزل الغناء/العزف، «.ستكر» ستكر نص متحرك،
 *          «.كيو» رمز QR. (البحث «.صور» في image-search.js، والترحيب في handler.)
 *          المفتاح ساكن في الـAPI، فالبوت ينادي بلا مفتاح.
 */

import { DIVIDER, errFrame } from '../lib/frames.js';
import { normalizeDigits, truncate } from '../lib/text.js';
import { dazaiErrorText, dazaiGetFor } from '../lib/dazai-api.js';
import { dazaiMediaFor } from '../lib/stellar-media.js';

const QUICK_BUTTONS = [{ id: 'cmd:menu', text: '📋 القائمة' }];

/** أقصى طول نص للبرات كما في الـAPI */
export const BRAT_MAX_CHARS = 120;

/** ينظّف نص البرات من الفراغات الزائدة ويحدّ طوله */
export function parseBratText(raw) {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, BRAT_MAX_CHARS);
}

/** ينظّف نص الأوامر النصية */
export function parseTextArg(raw, max = 120) {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** يقرأ إيموجيين من نص الأمر: «😀 😍» أو «😀😍» أو «😀+😍» أو «1f600 1f60d» */
export function parseEmojiPair(raw) {
  const text = normalizeDigits(String(raw ?? '')).trim();
  if (!text) return null;
  const tokens = text
    .split(/[\s,،+|]+/u)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length >= 2) return [tokens[0], tokens[1]];
  const chars = Array.from(text);
  if (chars.length >= 2) return [chars[0], chars[1]];
  return null;
}

/** يرجع أول رابط http/https داخل النص أو null */
export function pickUrl(raw) {
  const match = String(raw ?? '')
    .trim()
    .match(/https?:\/\/\S{4,}/i);
  if (!match) return null;
  return match[0].replace(/[)\]}"'،]+$/, '');
}

/** يرسل وسائط من مخزن مؤقت (صورة/فيديو/صوت/ستكر) */
async function sendMedia(ctx, media, caption = '') {
  const type = String(media.contentType || '');
  try {
    if (type.startsWith('video/')) {
      await ctx.sendVideo(media.buffer, caption, type || 'video/mp4');
      return true;
    }
    if (type.includes('webp') && typeof ctx.sendSticker === 'function') {
      await ctx.sendSticker(media.buffer);
      if (caption) await ctx.reply(caption);
      return true;
    }
    if (type.startsWith('audio/') && typeof ctx.sendAudio === 'function') {
      await ctx.sendAudio(media.buffer, type || 'audio/mpeg');
      return true;
    }
    if (typeof ctx.sendImage === 'function') {
      await ctx.sendImage(media.buffer, caption, type || 'image/jpeg');
      return true;
    }
    await ctx.outbound?.send?.(
      ctx.jid,
      { image: media.buffer, caption },
      ctx.msg ? { quoted: ctx.msg } : {},
    );
    return true;
  } catch (err) {
    ctx.logger?.warn?.({ err: err?.message }, 'فشل إرسال وسائط من Dazai API');
    return false;
  }
}

/** ينادي الـAPI ويرسل النتيجة، ويرد بالخطأ العربي عند الفشل */
async function runMedia(ctx, { path, params, caption, emptyReply }) {
  const media = await dazaiMediaFor(
    { cfg: ctx.cfg, env: ctx.env || process.env, fetchImpl: ctx.fetchImpl },
    path,
    params,
  );
  if (!media.ok) {
    return ctx.reply(errFrame(dazaiErrorText(media.error), 'Stellar'));
  }
  const sent = await sendMedia(ctx, media, caption);
  if (!sent) return ctx.reply(emptyReply || 'ما قدرت أرسل الملف، جرّب بعد لحظات.');
  return null;
}

/** «.برات <نص>»: فيديو برات */
export async function runBrat(ctx, rest) {
  const text = parseBratText(rest ?? ctx.rest ?? (ctx.args || []).join(' '));
  if (!text) return ctx.reply('اكتب النص بعد الأمر: .برات دزاي');
  return runMedia(ctx, {
    path: '/api/brat',
    params: { text, format: 'mp4' },
    caption: `🖤 ${truncate(text, 60)}`,
  });
}

/** «.دمج <إيموجي1> <إيموجي2>» */
export async function runEmojiMix(ctx, rest) {
  const pair = parseEmojiPair(rest ?? ctx.rest ?? (ctx.args || []).join(' '));
  if (!pair) return ctx.reply('اكتب إيموجيين بعد الأمر: .دمج 😀 😍');
  const [e1, e2] = pair;
  return runMedia(ctx, {
    path: '/api/emoji/mix',
    params: { e1, e2 },
    caption: `🎨 ${e1} + ${e2}`,
  });
}

/** «.سكرين <رابط>»: لقطة شاشة للموقع */
export async function runScreenshot(ctx, rest) {
  const url = pickUrl(rest ?? ctx.rest ?? (ctx.args || []).join(' '));
  if (!url) return ctx.reply('أرسل رابط الموقع مع الأمر: .سكرين example.com');
  const device = /موبايل|هاتف|جوال|mobile/i.test(String(rest || '')) ? 'mobile' : 'pc';
  return runMedia(ctx, {
    path: '/api/ssweb',
    params: { url: /^https?:\/\//i.test(url) ? url : `https://${url}`, device },
    caption: `🌐 ${truncate(url, 60)}`,
  });
}

/** «.كلم <نص>»: رسالة صوتية */
export async function runTts(ctx, rest) {
  const text = parseTextArg(rest ?? ctx.rest ?? (ctx.args || []).join(' '), 300);
  if (!text) return ctx.reply('اكتب النص بعد الأمر: .كلم مرحبا');
  const lang = /[\u0600-\u06FF]/.test(text) ? 'ar' : 'en';
  return runMedia(ctx, {
    path: '/api/tts',
    params: { text, lang },
    caption: '',
    emptyReply: 'ما قدرت أرسل الصوت، جرّب بعد لحظات.',
  });
}

/** «.غنا <رابط>»: إزالة الغناء أو العزف من مقطع */
export async function runVocal(ctx, rest) {
  const raw = String(rest ?? ctx.rest ?? (ctx.args || []).join(' '));
  const url = pickUrl(raw);
  if (!url) return ctx.reply('أرسل رابط ملف صوتي مع الأمر: .غنا <رابط>');
  const wantsVocal = /(^|\s)(غنا|غناء|vocal)(\s|$)/i.test(raw.replace(url, ' ').trim());
  const mode = wantsVocal ? 'vocal' : 'instrumental';
  const res = await dazaiGetFor(ctx, '/api/vocal', { url, mode });
  if (!res.ok) return ctx.reply(errFrame(dazaiErrorText(res.error), 'Stellar'));
  const fileUrl = res.data?.url;
  if (!fileUrl) return ctx.reply('المعالجة رجعت بلا ملف، جرّب رابطًا آخر.');

  try {
    const fetchImpl = ctx.fetchImpl || fetch;
    const direct = await fetchImpl(fileUrl, {
      signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(30000) : undefined,
    });
    if (direct?.ok) {
      const buffer = Buffer.from(await direct.arrayBuffer());
      if (buffer.length) {
        if (typeof ctx.sendAudio === 'function') await ctx.sendAudio(buffer, 'audio/mpeg');
        return null;
      }
    }
  } catch {
    // نكمل بالرد بالرابط
  }
  return ctx.reply(`تمت المعالجة، وهذا الملف:\n${fileUrl}`);
}

/** «.ستكر <نص>»: ستكر نص متحرك */
export async function runTextSticker(ctx, rest) {
  const text = parseTextArg(rest ?? ctx.rest ?? (ctx.args || []).join(' '), 120);
  if (!text) return ctx.reply('اكتب النص بعد الأمر: .ستكر دزاي');
  return runMedia(ctx, {
    path: '/api/attp',
    params: { text },
    caption: `✨ ${truncate(text, 60)}`,
    emptyReply: 'ما قدرت أرسل الستكر، جرّب بعد لحظات.',
  });
}

/** «.كيو <نص>»: رمز QR عبر Stellar أولًا ثم المصدر القديم */
export async function runQr(ctx, rest) {
  const text = parseTextArg(rest ?? ctx.rest ?? (ctx.args || []).join(' '), 500);
  if (!text) return ctx.reply('اكتب النص بعد الأمر: .كيو مرحبا');
  const media = await dazaiMediaFor(
    { cfg: ctx.cfg, env: ctx.env || process.env, fetchImpl: ctx.fetchImpl },
    '/api/qr/stellar',
    { text, size: 512 },
  );
  if (media.ok) {
    const sent = await sendMedia(ctx, media, `🔳 QR: ${truncate(text, 60)}`);
    if (sent) return null;
  }
  const res = await dazaiGetFor(ctx, '/api/qr', { text, size: 512 });
  if (!res.ok || !res.data?.url) return ctx.reply(errFrame(dazaiErrorText(res?.error), 'Stellar'));
  return ctx.reply(`🔳 QR: ${res.data.url}`);
}

export const stellarMediaCommands = [
  {
    id: 'stellarBrat',
    name: 'برات',
    aliases: ['برت'],
    category: 'stickers',
    description: 'يحوّل نصك إلى فيديو برات قصير',
    usage: '.برات دزاي',
    async run(ctx) {
      return runBrat(ctx);
    },
  },
  {
    id: 'stellarEmojiMix',
    name: 'دمج',
    aliases: ['مكس'],
    category: 'stickers',
    description: 'يدمج إيموجيين في صورة واحدة',
    usage: '.دمج 😀 😍',
    async run(ctx) {
      return runEmojiMix(ctx);
    },
  },
  {
    id: 'stellarScreen',
    name: 'سكرين',
    aliases: ['شاشه', 'لقطه'],
    category: 'tools',
    description: 'لقطة شاشة لأي موقع (اكتب موبايل بعد الرابط للجوال)',
    usage: '.سكرين example.com',
    async run(ctx) {
      return runScreenshot(ctx);
    },
  },
  {
    id: 'stellarTts',
    name: 'كلم',
    aliases: ['نطقي', 'صوتي'],
    category: 'ai',
    description: 'يحوّل نصك إلى رسالة صوتية',
    usage: '.كلم مرحبا بالجميع',
    async run(ctx) {
      return runTts(ctx);
    },
  },
  {
    id: 'stellarVocal',
    name: 'غنا',
    aliases: ['عزف', 'موسيقى'],
    category: 'tools',
    description: 'يزيل الغناء من مقطع صوتي (والعزف إذا كتبت غنا)',
    usage: '.غنا <رابط ملف صوتي>',
    async run(ctx) {
      return runVocal(ctx);
    },
  },
  {
    id: 'stellarSticker',
    name: 'ستكر',
    aliases: ['اتتب'],
    category: 'stickers',
    description: 'ستكر نص متحرك من كلامك',
    usage: '.ستكر دزاي',
    async run(ctx) {
      return runTextSticker(ctx);
    },
  },
  {
    id: 'stellarQr',
    name: 'كيو',
    aliases: ['كود', 'باركود'],
    category: 'tools',
    description: 'رمز QR لأي نص',
    usage: '.كيو مرحبا',
    async run(ctx) {
      return runQr(ctx);
    },
  },
];

/** زر القائمة مشترك */
export const STELLAR_MEDIA_BUTTONS = QUICK_BUTTONS;

/** فاصل مشترك */
export const STELLAR_MEDIA_DIVIDER = DIVIDER;
