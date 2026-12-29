/**
 * ملف: src/plugins/image-search.js
 * الوظيفة: أمر «.صور <كلمة>» للبحث عن الصور.
 *          المصدر الأول (بطلب المالك): Stellar Labs عبر Dazai API
 *          (GET /api/img/gsearch — بحث صور جوجل يرجّع الصورة نفسها).
 *          البديل عند فشله: GET /api/img/search (ويكيميديا كومنز ثم Openverse)
 *          ويُعرض منه أول صورة وبقية النتائج كروابط.
 */

import { DIVIDER, errFrame } from '../lib/frames.js';
import { truncate } from '../lib/text.js';
import { dazaiErrorText, dazaiGetFor } from '../lib/dazai-api.js';
import { dazaiMediaFor } from '../lib/stellar-media.js';
import { sendImageUrl } from './dazai-api.js';

const SEARCH_BUTTONS = [{ id: 'cmd:menu', text: '📋 القائمة' }];

/** ينظّف كلمة البحث من الفراغات الزائدة ويحدّ طولها */
export function parseImageQuery(raw) {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

/** يرسل صورة من مخزن مؤقت أو من رابط عبر طابور الإرسال */
async function sendImage(ctx, media, url, caption) {
  if (media?.ok) {
    try {
      if (typeof ctx.sendImage === 'function') {
        await ctx.sendImage(media.buffer, caption, media.contentType || 'image/jpeg');
        return true;
      }
      await ctx.outbound?.send?.(
        ctx.jid,
        { image: media.buffer, caption },
        ctx.msg ? { quoted: ctx.msg } : {},
      );
      return true;
    } catch (err) {
      ctx.logger?.warn?.({ err: err?.message }, 'فشل إرسال صورة البحث من Stellar');
    }
  }
  if (url) return sendImageUrl(ctx, url, caption);
  return false;
}

/** ينفّذ بحث الصور: Stellar أولًا ثم ويكيميديا */
export async function runImageSearch(ctx) {
  const query = parseImageQuery(ctx.rest ?? (ctx.args || []).join(' '));
  if (!query) {
    return ctx.reply('اكتب كلمة بعد الأمر: .صور قطة | .صور mountain');
  }

  // 1) Stellar (بحث صور جوجل) — المصدر الأساسي
  const stellar = await dazaiMediaFor(
    { cfg: ctx.cfg, env: ctx.env || process.env, fetchImpl: ctx.fetchImpl },
    '/api/img/gsearch',
    { q: query },
  );
  if (stellar.ok) {
    const sent = await sendImage(ctx, stellar, null, `🔍 ${truncate(query, 60)}`);
    if (sent) return null;
  }

  // 2) البديل: ويكيميديا/أوبنفيرس مع قائمة نتائج إضافية
  const res = await dazaiGetFor(ctx, '/api/img/search', { q: query, n: 5 });
  if (!res.ok) {
    return ctx.reply(errFrame(dazaiErrorText(res?.error || stellar?.error), 'Dazai API'));
  }
  const images = Array.isArray(res.data?.images)
    ? res.data.images.filter((img) => img && typeof img.url === 'string' && /^https?:\/\//.test(img.url))
    : [];
  if (!images.length) {
    return ctx.panel(
      `🔍 بحث صور: ${truncate(query, 40)}`,
      [`ما لقيت صورًا عن «${query}».`, 'جرّب كلمة أبسط أو بالإنجليزية.'],
      { buttons: SEARCH_BUTTONS },
    );
  }
  const first = images[0];
  const title = first.title ? truncate(String(first.title), 80) : '';
  const caption = `🔍 ${truncate(query, 40)}${title ? ` — ${title}` : ''}`;
  await sendImageUrl(ctx, first.url, caption);

  const more = images.slice(1, 5);
  if (!more.length) return null;
  const lines = [];
  for (const img of more) {
    const label = img.title ? truncate(String(img.title), 60) : 'صورة';
    lines.push(`✦ ${label}`);
    lines.push(img.pageUrl || img.url);
  }
  lines.push(DIVIDER);
  lines.push('افتح الرابط لعرض الصورة.');
  return ctx.panel(`🖼️ نتائج أكثر عن «${truncate(query, 40)}»`, lines, { buttons: SEARCH_BUTTONS });
}

export const imageSearchCommands = [
  {
    id: 'imageSearch',
    name: 'صور',
    aliases: ['بحث_صور', 'بحث صور', 'ابحث_صور', 'صوره_بحث', 'imgsearch', 'image_search'],
    category: 'stickers',
    description: 'بحث عن صور ويرسل أول نتيجة (Stellar ثم ويكيميديا كومنز)',
    usage: '.صور قطة',
    async run(ctx) {
      return runImageSearch(ctx);
    }
  }
];
