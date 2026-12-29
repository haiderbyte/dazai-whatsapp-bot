/**
 * ملف: src/plugins/stickers.js
 * الوظيفة: أوامر الملصقات:
 *   - «.ملصق» (1.10.15): صانع ملصقات — رد على صورة/فيديو/ملصق أو أرسل صورة/
 *     فيديو بتعليق «.ملصق» فيحوّلها البوت إلى ملصق عبر wa-sticker-formatter
 *     (pack «DAZAI BOT»، author «بوت دازاي»، FULL، quality 45). وإن كُتب اسم
 *     ملصق محفوظ بعد الأمر يرسله (توافق مع السلوك القديم).
 *   - «.حفظ_ملصق»: حفظ ملصق من رسالة مردود عليها بالاسم.
 *   - «.ملصقات»: قائمة الملصقات المحفوظة. و«.حذف_ملصق»: حذف ملصق.
 */

import { DIVIDER, kv, errFrame } from '../lib/frames.js';
import { formatNumber } from '../lib/text.js';
import { stickerKey } from '../data/stickers.js';
import { mediaTypeOf } from '../lib/viewonce.js';

/** هل الرسالة المردود عليها ملصق؟ */
function hasQuotedSticker(ctx) {
  return Boolean(ctx.quoted?.stickerMessage);
}

/** تفاعل سريع على رسالة الأمر (⏳ قبل الصنع و✨ بعد النجاح) */
export async function reactToCommand(ctx, emoji) {
  try {
    const key = ctx.key || ctx.msg?.key;
    if (typeof ctx.sock?.sendMessage !== 'function' || !key) return;
    await ctx.sock.sendMessage(ctx.jid, { react: { text: emoji, key } });
  } catch {
    // التفاعل اختياري
  }
}

/**
 * يحوّل Buffer إلى ملصق webp عبر wa-sticker-formatter.
 * نفصل الاستيراد في دالة حتى تنجح الاختبارات بدون تثبيت المكتبة محليًا،
 * ولتمرير مكتبة بديلة في الاختبارات عبر loader.
 */
export async function createStickerBuffer(buffer, { loader = null } = {}) {
  if (!buffer || !buffer.length) throw new Error('empty_media_buffer');
  let lib;
  if (typeof loader === 'function') {
    lib = await loader();
  } else {
    const mod = await import('wa-sticker-formatter');
    lib = mod?.default && mod.default.Sticker ? mod.default : mod;
  }
  const Sticker = lib?.Sticker;
  const StickerTypes = lib?.StickerTypes || { FULL: 'full' };
  if (typeof Sticker !== 'function') throw new Error('wa-sticker-formatter unavailable');
  const sticker = new Sticker(buffer, {
    pack: 'DAZAI BOT',
    author: 'بوت دازاي',
    type: StickerTypes.FULL || 'full',
    quality: 45
  });
  const out = await sticker.toBuffer();
  if (!out || !out.length) throw new Error('empty_sticker_output');
  return out;
}

/** يحدد مصدر الوسائط للملصق: مقتبسة، أو رسالة الأمر نفسها، أو ملتقطة */
export function stickerMediaSource(ctx) {
  const quoted = ctx.quotedRaw || ctx.quoted || null;
  if (quoted) {
    const kind = mediaTypeOf(quoted);
    return { which: 'quoted', kind, media: quoted };
  }
  const own = ctx.msg?.message || null;
  if (own) {
    const kind = mediaTypeOf(own);
    if (kind) return { which: 'message', kind, media: own };
  }
  const captured = ctx.runtime?.viewOnceVault?.getCaptured?.(ctx.quotedId) || ctx.getCapturedViewOnce?.(ctx.quotedId);
  if (captured?.buffer) return { which: 'captured', kind: captured.kind || 'image', media: null, captured };
  return null;
}

/** مدة الفيديو بالثواني إن توفرت */
function videoSeconds(media) {
  const inner = media?.viewOnceMessage?.message || media?.viewOnceMessageV2?.message || media?.viewOnceMessageV2Extension?.message || media;
  const v = inner?.videoMessage || inner?.ptvMessage || null;
  const n = Number(v?.seconds);
  return Number.isFinite(n) ? n : 0;
}

export const stickerCommands = [
  {
    id: 'saveSticker',
    name: 'حفظ_ملصق',
    aliases: ['حفظ ملصق', 'حفظ_الملصق', 'save_sticker'],
    category: 'stickers',
    description: 'حفظ ملصق (رد على الملصق واكتب الاسم)',
    usage: '.حفظ_ملصق اسم | ثم أرسل .ملصق اسم',
    async run(ctx) {
      if (!ctx.stickers) return ctx.reply('مخزن الملصقات غير متاح.');
      const name = (ctx.rest || '').trim();
      if (!name) return ctx.reply('اكتب اسمًا للملصق بعد الأمر. مثال: .حفظ_ملصق ضحكة (رد على ملصق)');
      if (!hasQuotedSticker(ctx)) {
        return ctx.reply('ردّ على رسالة ملصق واكتب: .حفظ_ملصق <الاسم>');
      }
      const media = await ctx.downloadMedia('quoted');
      if (!media) return ctx.reply('تعذّر تنزيل الملصق.');
      if (media.tooBig) return ctx.reply('حجم الملصق كبير جدًا.');
      const res = ctx.stickers.save(name, media.buffer, { savedBy: ctx.sender });
      if (!res.ok) return ctx.reply(`تعذّر الحفظ: ${res.error}`);
      return ctx.panel('✅ تم حفظ الملصق', [
        kv('الاسم', name),
        kv('الحجم', `${Math.round(media.buffer.length / 1024)} كيلوبايت`),
        DIVIDER,
        `لإرساله: .ملصق ${name}`
      ], {
        buttons: [
          { id: 'cmd:stickers', text: '📋 الملصقات' },
          { id: 'cmd:menu', text: '📋 الأوامر' }
        ]
      });
    }
  },
  {
    id: 'sticker',
    name: 'ملصق',
    aliases: ['ستيكر', 'صنع_ملصق', 'ملصق_جديد', 'sticker', 'make_sticker'],
    category: 'stickers',
    description: 'صانع ملصقات: رد على صورة/فيديو/ملصق أو أرسل صورة بتعليق .ملصق',
    usage: '.ملصق (رد على صورة أو فيديو حتى 8 ثواني) | .ملصق اسم_ملصق_محفوظ',
    async run(ctx) {
      const src = stickerMediaSource(ctx);
      const name = (ctx.rest || '').trim();

      // توافق قديم: .ملصق <اسم> يرسل ملصقًا محفوظًا إن لم تكن هناك وسائط
      if (!src && name && ctx.stickers) {
        const found = ctx.stickers.get(name);
        if (found) {
          await ctx.sendSticker(found.buffer);
          return null;
        }
        return ctx.reply(`ما لقيت ملصقًا باسم «${name}»، وردّ على صورة أو فيديو واكتب .ملصق لصنعه.`);
      }

      if (!src) {
        return ctx.reply(
          'ردّ على صورة أو فيديو أو ملصق واكتب: .ملصق\nأو أرسل الصورة/الفيديو بتعليق: .ملصق'
        );
      }

      const kind = src.kind || '';
      if (kind === 'video' && videoSeconds(src.media) > 8) {
        return ctx.reply(errFrame('فيديو أقل من 8 ثواني عشان يصير ملصق.', 'ملصق'));
      }

      await reactToCommand(ctx, '⏳');
      try {
        let dl = null;
        if (src.captured?.buffer) {
          dl = { buffer: src.captured.buffer, tooBig: false };
        } else if (typeof ctx.downloadMedia === 'function') {
          dl = await ctx.downloadMedia(src.which === 'message' ? 'message' : 'quoted');
        }
        if (!dl?.buffer) {
          return ctx.reply(errFrame('تعذّر تنزيل الوسائط، جرّب ترسلها ثاني.', 'ملصق'));
        }
        if (dl.tooBig) return ctx.reply(errFrame('حجم الوسائط كبير على الملصق.', 'ملصق'));

        const stickerBuffer = await createStickerBuffer(dl.buffer, { loader: ctx.stickerLibraryLoader });
        if (typeof ctx.sendSticker === 'function') await ctx.sendSticker(stickerBuffer);
        else await ctx.outbound.send(ctx.jid, { sticker: stickerBuffer, mimetype: 'image/webp' }, {});
        await reactToCommand(ctx, '✨');
        return null;
      } catch (err) {
        ctx.logger?.warn?.({ err: err?.message }, 'فشل صنع الملصق');
        const errMsg = String(err?.message || '');
        const missingLib =
          err?.code === 'ERR_MODULE_NOT_FOUND' ||
          errMsg.includes('wa-sticker-formatter') ||
          errMsg.includes('Cannot find package') ||
          errMsg.includes('wa-sticker-formatter unavailable');
        const reason = missingLib
          ? 'مكتبة الملصقات غير مثبتة. شغّل npm install في مجلد البوت ثم أعد التشغيل (.اعاده_تشغيل) — أو .تحديث يجرب التثبيت تلقائيًا.'
          : errMsg === 'empty_sticker_output'
            ? 'تعذّر صنع الملصق من الوسائط، جرّب صورة أو فيديو ثاني.'
            : 'تعذّر صنع الملصق، جرّب صورة أو فيديو ثاني.';
        return ctx.reply(errFrame(reason, 'ملصق'));
      }
    }
  },
  {
    id: 'stickers',
    name: 'ملصقات',
    aliases: ['الملصقات', 'stickers'],
    category: 'stickers',
    description: 'قائمة الملصقات المحفوظة',
    usage: '.ملصقات',
    async run(ctx) {
      const list = ctx.stickers ? ctx.stickers.list() : [];
      if (!list.length) {
        return ctx.panel('🖼️ الملصقات', ['ما فيه ملصقات محفوظة بعد.', 'احفظ واحدًا بالرد على ملصق: .حفظ_ملصق اسم']);
      }
      const lines = list.slice(0, 40).map((s, i) => `${i + 1}. ${s.name}`);
      if (list.length > 40) lines.push(`… و${list.length - 40} أخرى`);
      return ctx.panel('🖼️ الملصقات المحفوظة', lines, {
        buttons: [{ id: 'cmd:menu', text: '📋 الأوامر' }]
      });
    }
  },
  {
    id: 'deleteSticker',
    name: 'حذف_ملصق',
    aliases: ['حذف ملصق', 'delete_sticker'],
    category: 'stickers',
    adminOnly: true,
    description: 'حذف ملصق محفوظ بالاسم (للمالك/المشرف)',
    usage: '.حذف_ملصق اسم',
    async run(ctx) {
      const name = (ctx.rest || '').trim();
      if (!name) return ctx.reply('اكتب اسم الملصق: .حذف_ملصق ضحكة');
      const removed = ctx.stickers.remove(name);
      return ctx.panel('🗑️ حذف ملصق', [removed ? `حُذف «${name}»` : `ما لقيت ملصقًا باسم «${name}»`]);
    }
  }
];

export { formatNumber, stickerKey };
