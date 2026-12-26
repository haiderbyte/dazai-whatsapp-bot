/**
 * ملف: src/plugins/downloads.js
 * الوظيفة: أوامر تحميل الوسائط من تيك توك وإنستغرام وبينترست عبر مزوّد
 *         Stellar Labs (src/lib/providers.js): .تيك | .انستا | .بينترست،
 *         مع كشف المنصّة تلقائيًا من الرابط لأمر .تحميل، وإرسال أول فيديو
 *         (أو مستند عند فشل الفيديو) ثم الصور، ورسائل عربية واضحة للأخطاء.
 * إضافة 1.10.7: تيك توك يروح أولًا إلى Dazai API (/api/dl/tiktok) إن وُجد
 *               المفتاح DAZAI_API_KEY، وإلا يرجع لمزوّد Stellar القديم.
 */

import { errFrame } from '../lib/frames.js';
import { truncate } from '../lib/text.js';
import { dazaiErrorText, dazaiGetFor, hasDazaiKey, notifyMissingKey } from '../lib/dazai-api.js';

/** منصّات Stellar المدعومة في أوامر التحميل */
export const STELLAR_CMD_PLATFORMS = ['tiktok', 'instagram', 'pinterest'];

/** أسماء المنصّات بالعربية */
export const PLATFORM_LABELS = {
  tiktok: 'تيك توك',
  instagram: 'إنستغرام',
  pinterest: 'بينترست',
  youtube: 'يوتيوب',
  facebook: 'فيسبوك'
};

/**
 * يكتشف المنصّة من الرابط: tiktok | instagram | pinterest | youtube |
 * facebook أو null إذا الرابط غير معروف.
 */
export function detectPlatform(url) {
  const u = String(url ?? '').toLowerCase();
  if (/(?:tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com|douyin\.com)/.test(u)) return 'tiktok';
  if (/(?:instagram\.com|instagr\.am)/.test(u)) return 'instagram';
  if (/(?:pinterest\.[a-z.]+|pin\.it)/.test(u)) return 'pinterest';
  if (/(?:youtube\.com|youtu\.be)/.test(u)) return 'youtube';
  if (/(?:facebook\.com|fb\.watch|fb\.com)/.test(u)) return 'facebook';
  return null;
}

/** رسالة عربية واضحة حسب رمز خطأ المزوّد */
export function downloadErrorMessage(err) {
  const code = err?.code;
  if (code === 'missing_key') return 'مفتاح Stellar (STELLAR_KEY) غير مضبوط. أضفه في ملف .env ثم أعد تشغيل البوت.';
  if (code === 'timeout') return 'خدمة التحميل تأخرت وما ردّت. جرّب بعد شوي.';
  if (code === 'http') return 'خدمة التحميل ردّت بخطأ. يمكن الرابط مو صحيح أو الخدمة متوقفة مؤقتًا.';
  if (code === 'empty' || code === 'no_media') return 'ما لقيت وسائط في هذا الرابط.';
  if (code === 'network') return 'تعذّر الاتصال بخدمة التحميل. تحقّق من الإنترنت.';
  if (code === 'no_provider' || code === 'providers_disabled') return 'خدمة التحميل غير متاحة حاليًا.';
  if (code === 'bad_input') return 'اكتب رابطًا صحيحًا.';
  return 'تعذّر تنزيل هذا الرابط حاليًا، جرّب رابطًا آخر أو بعد شوي.';
}

/** يرسل وسائط Stellar: أول فيديو (أو مستند عند الفشل) ثم الصور */
async function sendStellarMedia(ctx, out, platform) {
  const label = PLATFORM_LABELS[platform] || platform;
  const caption = `📥 ${label}${out.title ? ` — ${truncate(out.title, 80)}` : ''}`;
  let sent = 0;

  if (out.video) {
    try {
      await ctx.outbound.send(
        ctx.jid,
        { video: { url: out.video }, mimetype: 'video/mp4', caption },
        { quoted: ctx.msg }
      );
      sent += 1;
    } catch (err) {
      ctx.logger?.warn?.({ err: err?.message }, 'فشل إرسال الفيديو، نجرب كمستند');
      try {
        await ctx.outbound.send(
          ctx.jid,
          { document: { url: out.video }, mimetype: 'video/mp4', fileName: `${platform}.mp4`, caption },
          { quoted: ctx.msg }
        );
        sent += 1;
      } catch (e2) {
        ctx.logger?.warn?.({ err: e2?.message }, 'فشل إرسال المستند');
      }
    }
  } else if (out.audio) {
    try {
      await ctx.outbound.send(ctx.jid, { audio: { url: out.audio }, mimetype: 'audio/mpeg' }, { quoted: ctx.msg });
      sent += 1;
    } catch (err) {
      ctx.logger?.warn?.({ err: err?.message }, 'فشل إرسال الصوت');
    }
  }

  const images = Array.isArray(out.images) ? out.images.slice(0, 5) : [];
  for (let i = 0; i < images.length; i += 1) {
    try {
      const content = { image: { url: images[i] }, caption: sent === 0 && i === 0 ? caption : undefined };
      await ctx.outbound.send(ctx.jid, content, { quoted: ctx.msg });
      sent += 1;
    } catch (err) {
      ctx.logger?.warn?.({ err: err?.message }, 'فشل إرسال صورة التحميل');
    }
  }

  if (!sent) {
    if (out.video) {
      return ctx.reply(`ما قدرت أرسل الملف مباشرة، هذا رابط التحميل:\n${out.video}`);
    }
    return ctx.reply(errFrame('ما قدرت أرسل الوسائط من هذا الرابط. جرّب رابطًا ثاني.', 'تحميل'));
  }
  return null;
}

/**
 * تحميل تيك توك عبر Dazai API الخاص بالمالك (/api/dl/tiktok).
 * يرسل الفيديو من رابط data.video، ولول فشل الإرسال يرسله كمستند ثم كنص رابط.
 */
export async function runDazaiTiktok(ctx, link) {
  await ctx.outbound?.typing?.(ctx.jid);
  const res = await dazaiGetFor(ctx, '/api/dl/tiktok', { url: link });
  if (!res.ok || !res.data?.video) {
    ctx.logger?.warn?.({ err: res.error?.message }, 'فشل تحميل تيك توك من Dazai API');
    return ctx.reply(errFrame(dazaiErrorText(res.error), 'تحميل'));
  }
  const d = res.data;
  const caption = `🎵 تيك توك${d.title ? ` — ${truncate(d.title, 80)}` : ''}`;
  try {
    await ctx.outbound.send(
      ctx.jid,
      { video: { url: d.video }, mimetype: 'video/mp4', caption },
      { quoted: ctx.msg }
    );
    return null;
  } catch (err) {
    ctx.logger?.warn?.({ err: err?.message }, 'فشل إرسال فيديو تيك توك، نجرب كمستند');
    try {
      await ctx.outbound.send(
        ctx.jid,
        { document: { url: d.video }, mimetype: 'video/mp4', fileName: 'tiktok.mp4', caption },
        { quoted: ctx.msg }
      );
      return null;
    } catch (e2) {
      ctx.logger?.warn?.({ err: e2?.message }, 'فشل إرسال مستند تيك توك');
      return ctx.reply(`ما قدرت أرسل الفيديو مباشرة، هذا رابط التحميل:\n${d.video}`);
    }
  }
}

/**
 * يشغّل تحميل Stellar لمنصّة معيّنة. يستخدم مزوّدات ctx.ai.providers
 * مباشرة حتى تصل رموز الأخطاء (missing_key/http/empty…) ونترجمها لعربي.
 */
export async function runPlatformDownload(ctx, rawInput, { platformHint = null } = {}) {
  const raw = String(rawInput ?? '').trim();
  const prefix = ctx.cfg.prefixes?.[0] || '.';
  if (!raw) {
    return ctx.reply(`اكتب الرابط بعد الأمر، مثال: ${prefix}تيك https://vt.tiktok.com/xxxx`);
  }
  const match = raw.match(/https?:\/\/\S+/i);
  const link = match ? match[0] : '';
  if (!link) return ctx.reply('اكتب رابطًا صحيحًا يبدأ بـ https://');

  const platform = platformHint || detectPlatform(link);
  if (!platform || !STELLAR_CMD_PLATFORMS.includes(platform)) {
    return ctx.reply('الروابط المدعومة هنا: تيك توك، إنستغرام، بينترست.');
  }

  // 1.10.7: تيك توك على Dazai API أولًا، وإن غاب المفتاح نرجع لـ Stellar
  if (platform === 'tiktok') {
    if (hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
      return runDazaiTiktok(ctx, link);
    }
    await notifyMissingKey(ctx);
  }

  const providers = ctx.ai?.providers;
  const available =
    providers && providers.enabled && providers.list('download').some((p) => p.media === platform);
  if (!available) {
    return ctx.reply(errFrame('خدمة التحميل غير متاحة حاليًا.', 'تحميل'));
  }

  await ctx.outbound.typing(ctx.jid);
  let out;
  try {
    out = await providers.download({ url: link, kind: platform });
  } catch (err) {
    ctx.logger?.warn?.({ err: err?.message, code: err?.code }, 'فشل تحميل Stellar');
    return ctx.reply(errFrame(downloadErrorMessage(err), 'تحميل'));
  }
  return sendStellarMedia(ctx, out, platform);
}

const platformCommand = (platform, name, aliases, usage) => ({
  id: platform,
  name,
  aliases,
  category: 'tools',
  description: `تحميل فيديو/صور من ${PLATFORM_LABELS[platform]} (Stellar Labs)`,
  usage,
  async run(ctx) {
    return runPlatformDownload(ctx, ctx.rest, { platformHint: platform });
  }
});

export const downloadCommands = [
  platformCommand('tiktok', 'تيك', ['تيكتوك', 'تيك_توك', 'tiktok', 'tk'], '.تيك <رابط>'),
  platformCommand('instagram', 'انستا', ['انستقرام', 'انستغرام', 'instagram', 'ig'], '.انستا <رابط>'),
  platformCommand('pinterest', 'بينترست', ['بنترست', 'بينتر', 'pinterest', 'pin'], '.بينترست <رابط>')
];
