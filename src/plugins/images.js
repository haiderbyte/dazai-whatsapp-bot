/**
 * ملف: src/plugins/images.js
 * الوظيفة: أوامر 1.9.0 للصور ورسائل «العرض مرة واحدة»:
 *         - «.شوف» (أو .افتح/.اظهار): ترد على صورة/فيديو «عرض مرة واحدة»
 *           فيحفظها البوت من الرسالة ويرسلها كصورة/فيديو عادي يبقى في المحادثة.
 *         - «.احفظ <اسم>»: حفظ صورة/فيديو (عرض مرة واحدة أو عادي) للأبد بالاسم (للمالك).
 *         - «.صورة <اسم>» (أو .عرض <اسم>): إرسال صورة محفوظة بالاسم.
 *         - «.صوري»: قائمة الصور المحفوظة.
 *         - «.حذف_صورة <اسم>»: حذف صورة محفوظة (للمالك).
 *
 * الملاحظة: الحفظ التلقائي لصور «العرض مرة واحدة» إعداد للمالك في «.اعدادات».
 */

import { DIVIDER, kv } from '../lib/frames.js';
import { formatNumber, normalizeArabic, truncate } from '../lib/text.js';
import { mediaTypeOf, isViewOnceWrapper } from '../lib/viewonce.js';

/** هل يسمح المالك لغير المالك بعرض الصور المحفوظة؟ (الافتراضي: نعم) */
export function canViewSavedImages(ctx) {
  if (ctx.isOwner) return true;
  const opt = ctx.access?.get?.();
  return !opt?.imagesOwnerOnly;
}

function kindLabel(kind) {
  switch (kind) {
    case 'image':
      return 'صورة';
    case 'video':
      return 'فيديو';
    case 'audio':
      return 'صوت';
    case 'sticker':
      return 'ملصق';
    case 'document':
      return 'مستند';
    default:
      return 'وسائط';
  }
}

function defaultMime(kind) {
  if (kind === 'video') return 'video/mp4';
  if (kind === 'audio') return 'audio/ogg';
  if (kind === 'sticker') return 'image/webp';
  return 'image/jpeg';
}

/** نص خطأ واضح لفشل تنزيل وسائط «العرض مرة واحدة» (منتهية أو سبق فتحها) */
export function mediaDownloadErrorText(media, fallback = 'تعذّر تنزيل الوسائط — جرّب ترد عليها ثاني.') {
  if (media?.tooBig) return 'حجم الملف كبير، ما أقدر أنزّله.';
  if (media?.error === 'expired' || media?.error === 'failed') {
    return 'الوسائط انتهت صلاحيتها أو ما نزلت — رد على الرسالة بسرعة قبل ما تنفتح.';
  }
  return fallback;
}

/** يرسل وسائط محفوظة كنوعها العادي (صورة/فيديو/صوت/ملصق) */
async function sendStoredMedia(ctx, media, caption = '') {
  const mimetype = String(media.mimetype || '').toLowerCase();
  if (mimetype.startsWith('video/')) return ctx.sendVideo(media.buffer, caption, mimetype);
  if (mimetype.startsWith('audio/')) return ctx.sendAudio(media.buffer, mimetype);
  if (mimetype === 'image/webp' && ctx.sendSticker) return ctx.sendSticker(media.buffer);
  return ctx.sendImage(media.buffer, caption, mimetype || 'image/jpeg');
}

export const imageCommands = [
  {
    id: 'see',
    name: 'شوف',
    aliases: ['افتح', 'اظهار', 'إظهار', 'عرض_مره_واحده', 'فتح_العرض', 'viewonce'],
    category: 'stickers',
    description: 'يفتح صورة/فيديو «العرض مرة واحدة» المردود عليها ويرسلها عادية',
    usage: '.شوف (رد على رسالة عرض مرة واحدة)',
    async run(ctx) {
      if (!ctx.quoted) {
        return ctx.reply('ردّ على صورة أو فيديو «العرض مرة واحدة» واكتب: .شوف');
      }
      const quotedSource = ctx.quotedRaw || ctx.quoted;
      const kind = mediaTypeOf(ctx.quoted);
      if (!kind || kind === 'document' || kind === 'sticker') {
        if (isViewOnceWrapper(quotedSource)) {
          return ctx.reply('الوسائط انتهت صلاحيتها أو ما نزلت — رد على الرسالة بسرعة قبل ما تنفتح.');
        }
        return ctx.reply('الرسالة المردود عليها ما فيها صورة أو فيديو أقدر أعرضه.');
      }
      const media = await ctx.downloadMedia('quoted');
      if (!media?.buffer) {
        return ctx.reply(
          mediaDownloadErrorText(media, 'تعذّر تنزيل الوسائط — الوسائط انتهت صلاحيتها أو ما نزلت، رد على الرسالة بسرعة.')
        );
      }
      const raw = ctx.quoted?.[`${kind}Message`] || {};
      const mimetype = String(raw.mimetype || defaultMime(kind)).toLowerCase();
      const caption = String(raw.caption || '').trim();
      if (kind === 'video') await ctx.sendVideo(media.buffer, caption, mimetype);
      else if (kind === 'audio') await ctx.sendAudio(media.buffer, mimetype);
      else await ctx.sendImage(media.buffer, caption, mimetype);
      return null;
    }
  },
  {
    id: 'saveImage',
    name: 'احفظ',
    aliases: ['حفظ_صوره', 'حفظ صوره', 'احفظ_صوره', 'save_image'],
    category: 'stickers',
    ownerOnly: true,
    description: 'حفظ صورة/فيديو (أو عرض مرة واحدة) للأبد بالاسم (للمالك)',
    usage: '.احفظ اسم (رد على الصورة أو الفيديو)',
    async run(ctx) {
      if (!ctx.images) return ctx.reply('مخزن الصور غير متاح.');
      const name = String(ctx.rest || '').trim();
      if (!name) return ctx.reply('اكتب اسمًا للصورة بعد الأمر: .احفظ اسم (رد على الصورة)');
      if (!ctx.quoted) return ctx.reply('ردّ على الصورة أو الفيديو واكتب: .احفظ <الاسم>');
      const kind = mediaTypeOf(ctx.quoted);
      if (!kind || kind === 'document') {
        return ctx.reply('الرسالة المردود عليها ما فيها صورة أو فيديو أقدر أحفظه.');
      }
      const media = await ctx.downloadMedia('quoted');
      if (!media?.buffer) {
        return ctx.reply(
          mediaDownloadErrorText(media, 'تعذّر تنزيل الصورة — الوسائط انتهت صلاحيتها أو ما نزلت، رد على الرسالة بسرعة.')
        );
      }
      const raw = ctx.quoted?.[`${kind}Message`] || {};
      const mimetype = String(raw.mimetype || defaultMime(kind)).toLowerCase();
      const saved = ctx.images.save(name, media.buffer, { mimetype, savedBy: ctx.sender });
      if (!saved.ok) return ctx.reply(`تعذّر الحفظ: ${saved.error}`);
      return ctx.panel('✅ تم حفظ الصورة', [
        kv('الاسم', name),
        kv('النوع', kindLabel(kind)),
        kv('الحجم', `${Math.round(media.buffer.length / 1024)} كيلوبايت`),
        DIVIDER,
        `لإرسالها: .صورة ${name}`
      ], {
        buttons: [
          { id: 'cmd:images', text: 'صوري' },
          { id: 'cmd:menu', text: 'الأوامر' }
        ]
      });
    }
  },
  {
    id: 'image',
    name: 'صوره',
    aliases: ['صورة', 'عرض', 'عرض_صوره', 'اعرض', 'image', 'send_image'],
    category: 'stickers',
    description: 'إرسال صورة محفوظة بالاسم',
    usage: '.صورة اسم | .عرض اسم',
    async run(ctx) {
      if (!canViewSavedImages(ctx)) {
        return ctx.reply('عرض الصور المحفوظة للمالك فقط حاليًا.');
      }
      if (!ctx.images) return ctx.reply('مخزن الصور غير متاح.');
      const name = String(ctx.rest || '').trim();
      if (!name) {
        return ctx.panel('🖼️ الصور المحفوظة', [
          'اكتب اسم الصورة بعد الأمر: .صورة اسم',
          'وتشوف القائمة كاملة بـ .صوري'
        ]);
      }
      const found = ctx.images.get(name);
      if (!found) {
        return ctx.reply(`ما لقيت صورة باسم «${name}». اكتب .صوري لعرض الأسماء المحفوظة.`);
      }
      await sendStoredMedia(ctx, found);
      return null;
    }
  },
  {
    id: 'images',
    name: 'صوري',
    aliases: ['صور', 'الصور', 'صور_محفوظه', 'صوري_المحفوظه', 'images'],
    category: 'stickers',
    description: 'قائمة الصور والفيديوهات المحفوظة',
    usage: '.صوري',
    async run(ctx) {
      if (!canViewSavedImages(ctx)) {
        return ctx.reply('عرض الصور المحفوظة للمالك فقط حاليًا.');
      }
      const list = ctx.images ? ctx.images.list() : [];
      if (!list.length) {
        return ctx.panel('🖼️ الصور المحفوظة', [
          'ما فيه صور محفوظة بعد.',
          'ردّ على صورة واكتب: .احفظ اسم',
          'أو ردّ على «عرض مرة واحدة» بـ .شوف ثم .احفظ اسم'
        ]);
      }
      const lines = [`العدد: ${formatNumber(list.length)}`];
      for (const img of list.slice(0, 40)) {
        const tag = img.auto ? ' (تلقائي)' : '';
        lines.push(`✦ ${img.name}${tag} — ${Math.round((img.size || 0) / 1024)} كيلوبايت`);
      }
      if (list.length > 40) lines.push(`… و${formatNumber(list.length - 40)} أخرى`);
      lines.push(DIVIDER);
      lines.push('لإرسال أي صورة: .صورة الاسم');
      return ctx.panel('🖼️ الصور المحفوظة', lines, {
        buttons: [{ id: 'cmd:menu', text: 'الأوامر' }]
      });
    }
  },
  {
    id: 'deleteImage',
    name: 'حذف_صوره',
    aliases: ['حذف صوره', 'حذف_صورة', 'امسح_صوره', 'delete_image'],
    category: 'stickers',
    ownerOnly: true,
    description: 'حذف صورة محفوظة بالاسم (للمالك)',
    usage: '.حذف_صورة اسم',
    async run(ctx) {
      const name = String(ctx.rest || '').trim();
      if (!name) return ctx.reply('اكتب اسم الصورة: .حذف_صورة اسم');
      if (!ctx.images) return ctx.reply('مخزن الصور غير متاح.');
      const removed = ctx.images.remove(name);
      return ctx.panel('🗑️ حذف صورة', [
        removed ? `حُذفت «${name}»` : `ما لقيت صورة باسم «${name}»`
      ]);
    }
  }
];
