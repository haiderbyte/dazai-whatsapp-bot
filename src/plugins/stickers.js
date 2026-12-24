/**
 * ملف: src/plugins/stickers.js
 * الوظيفة: أوامر الملصقات: حفظ ملصق من رسالة مردود عليها، إرساله بالاسم،
 *         عرض قائمة الملصقات المحفوظة، وحذف ملصق. تُخزَّن في data/stickers.json.
 */

import { DIVIDER, kv } from '../lib/frames.js';
import { formatNumber } from '../lib/text.js';
import { stickerKey } from '../data/stickers.js';

/** هل الرسالة المردود عليها ملصق؟ */
function hasQuotedSticker(ctx) {
  return Boolean(ctx.quoted?.stickerMessage);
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
          { id: 'cmd:stickers', text: 'الملصقات' },
          { id: 'cmd:menu', text: 'الأوامر' }
        ]
      });
    }
  },
  {
    id: 'sticker',
    name: 'ملصق',
    aliases: ['ستيكر', 'ارسل_ملصق', 'ملصق_جاهز', 'sticker'],
    category: 'stickers',
    description: 'إرسال ملصق محفوظ بالاسم',
    usage: '.ملصق اسم',
    async run(ctx) {
      if (!ctx.stickers) return ctx.reply('مخزن الملصقات غير متاح.');
      const name = (ctx.rest || '').trim();
      if (!name) {
        const list = ctx.stickers.list();
        if (!list.length) return ctx.panel('🖼️ الملصقات', ['ما فيه ملصقات محفوظة بعد. احفظ واحدًا بـ .حفظ_ملصق']);
        return ctx.panelList(
          '🖼️ الملصقات المحفوظة',
          [`العدد: ${formatNumber(list.length)}`, 'اختر ملصقًا لإرساله'],
          [{ title: 'الملصقات', rows: list.slice(0, 10).map((s) => ({ id: `stick:${s.key || stickerKey(s.name)}`, title: s.name })) }],
          { buttonText: 'الملصقات' }
        );
      }
      const found = ctx.stickers.get(name);
      if (!found) {
        return ctx.reply(`ما لقيت ملصقًا باسم «${name}». اكتب .ملصقات لعرض القائمة.`);
      }
      await ctx.sendSticker(found.buffer);
      return null;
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
        buttons: [{ id: 'cmd:menu', text: 'الأوامر' }]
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
