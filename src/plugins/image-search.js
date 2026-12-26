/**
 * ملف: src/plugins/image-search.js
 * الوظيفة: أمر 1.10.10 «.صور <كلمة>» للبحث عن الصور عبر Dazai API
 *         (GET /api/img/search: ويكيميديا كومنز ثم ويكيبيديا ثم Openverse).
 *         يرسل أول نتيجة كصورة مع تعليق عربي قصير، ثم يعرض بقية النتائج
 *         كقائمة روابط مع زر القائمة.
 */

import { DIVIDER, errFrame } from '../lib/frames.js';
import { truncate } from '../lib/text.js';
import { dazaiErrorText, dazaiGetFor } from '../lib/dazai-api.js';
import { sendImageUrl } from './dazai-api.js';

const SEARCH_BUTTONS = [{ id: 'cmd:menu', text: 'القائمة' }];

/** ينظّف كلمة البحث من الفراغات الزائدة ويحدّ طولها */
export function parseImageQuery(raw) {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/** ينفّذ بحث الصور: يرسل الأولى ويقترح الباقي */
export async function runImageSearch(ctx) {
  const query = parseImageQuery(ctx.rest ?? (ctx.args || []).join(' '));
  if (!query) {
    return ctx.reply('اكتب كلمة بعد الأمر: .صور قطة | .صور mountain');
  }
  const res = await dazaiGetFor(ctx, '/api/img/search', { q: query, n: 5 });
  if (!res.ok) {
    return ctx.reply(errFrame(dazaiErrorText(res?.error), 'Dazai API'));
  }
  const images = Array.isArray(res.data?.images)
    ? res.data.images.filter((img) => img && typeof img.url === 'string' && /^https?:\/\//.test(img.url))
    : [];
  if (!images.length) {
    return ctx.panel(`🔍 بحث صور: ${truncate(query, 40)}`, [
      `ما لقيت صورًا عن «${query}».`,
      'جرّب كلمة أبسط أو بالإنجليزية.'
    ], { buttons: SEARCH_BUTTONS });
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
    description: 'بحث عن صور ويرسل أول نتيجة (ويكيميديا كومنز)',
    usage: '.صور قطة',
    async run(ctx) {
      return runImageSearch(ctx);
    }
  }
];
