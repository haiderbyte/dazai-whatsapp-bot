/**
 * ملف: src/plugins/about.js
 * الوظيفة: أوامر الهوية والإعداد الشخصي:
 *   - «.المطور»: بطاقة مطوّر البوت + مالكو البوت المعروفون وتشخيص كشف المالك
 *     (متاح للجميع مثل أي أمر عام — أوامر التحكم وحدها للمالك).
 *   - «.شخصيه»: تحديد شخصية ردود الذكاء أو عرضها/مسحها (للمالك فقط).
 *
 * ملاحظة: في 1.5.0 انتقل هذان الأمران من plugins/owner.js إلى هنا ليكون
 * «.المطور» متاحًا للجميع بدل أن يكون مقصورًا على المالك.
 */

import { DEVELOPER, DIVIDER, kv, ORN, errFrame } from '../lib/frames.js';
import { formatUptime } from '../lib/tools.js';
import { normalizeArabic } from '../lib/text.js';
import { maskPhone } from '../lib/permissions.js';
import { BOT_CONTACT } from '../lib/contact.js';

export const aboutCommands = [
  {
    id: 'developer',
    name: 'المطور',
    aliases: ['المطور', 'مطور', 'المالك', 'owner', 'creator', 'dev'],
    category: 'general',
    description: 'بطاقة مطوّر البوت ومالكي البوت المعروفين (متاح للجميع)',
    usage: '.المطور',
    async run(ctx) {
      // بطاقة جهة اتصال (vCard) باسم البوت «دزاري» ورقم +967778668253
      if (typeof ctx.sendContact === 'function') {
        await ctx.sendContact({ name: BOT_CONTACT.name, phone: BOT_CONTACT.phone });
        return null;
      }
      const check = ctx.ownerCheck || {
        isOwner: false,
        owners: [],
        identifiers: [],
        reason: 'بيانات المالك غير متاحة في هذه الرسالة'
      };
      const isOwnerMe = Boolean(check.isOwner);
      const owners = Array.isArray(check.owners) ? check.owners : [];
      const lines = [
        kv('الاسم', DEVELOPER.name),
        kv('الحساب', DEVELOPER.handle),
        kv('GitHub', DEVELOPER.github),
        DIVIDER,
        kv('البوت', ctx.cfg.botName),
        kv('النسخة', ctx.cfg.version || '1.6.0'),
        kv('مدة التشغيل', formatUptime(ctx.runtime?.startedAt)),
        DIVIDER,
        `${ORN.star} 👑 مالكو البوت: ${
          owners.length
            ? owners.map((o) => (isOwnerMe ? `+${o}` : maskPhone(o))).join(' | ')
            : 'ما فيه أحد مضبوط (BOT_OWNERS / config.owners)'
        }`,
        `${ORN.star} 📱 أنت: ${check.identifiers?.[0] || ctx.sender}`,
        `${ORN.star} ✅ مالك؟ ${isOwnerMe ? 'نعم' : 'لا'}`,
        `${ORN.star} 🔎 السبب: ${check.reason}`
      ];
      if (!isOwnerMe) {
        lines.push(
          `${ORN.star} 💡 صير مالكًا: ضع رقمك في BOT_OWNERS داخل .env أو owners في config/config.json ثم أعد التشغيل`
        );
      }
      const buttons = [
        { id: 'cmd:mynumber', text: 'رقمي' },
        { id: 'cmd:whatsnew', text: 'الجديد' }
      ];
      if (isOwnerMe) buttons.unshift({ id: 'cmd:settings', text: 'الإعدادات' });
      return ctx.panel('👨‍💻 مطوّر البوت', lines, { buttons });
    }
  },
  {
    id: 'personality',
    name: 'شخصيه',
    aliases: ['شخصية', 'طبع', 'طابع', 'persona', 'personality'],
    category: 'owner',
    description: 'تحديد شخصية البوت في ردود الذكاء أو عرضها (للمالك فقط)',
    usage: '.شخصيه مرح وخفيف وعربي بسيط | .شخصيه مسح',
    ownerOnly: true,
    async run(ctx) {
      const current = String(ctx.cfg.personality || '').trim();
      const rest = String(ctx.rest || '').trim();
      const save = () => {
        try {
          if (typeof ctx.saveConfig === 'function') ctx.saveConfig();
        } catch (err) {
          ctx.logger?.warn?.({ err: err?.message }, 'تعذّر حفظ الشخصية');
        }
      };
      if (!rest) {
        return ctx.panel('🎭 شخصية البوت', [
          `${ORN.star} الحالية: ${current || 'الافتراضية (مساعد عربي واضح ومختصر)'}`,
          `${ORN.star} للتغيير: ${ctx.cfg.prefixes[0]}شخصيه مرح وخفيف وعربي بسيط`,
          `${ORN.star} للحذف: ${ctx.cfg.prefixes[0]}شخصيه مسح`
        ], {
          buttons: [
            { id: 'cmd:settings', text: 'الإعدادات' },
            { id: 'cmd:ask', text: 'جرّب الذكاء' }
          ]
        });
      }
      const normalized = normalizeArabic(rest);
      if (['مسح', 'حذف', 'الغاء', 'reset', 'clear', 'off'].includes(normalized)) {
        ctx.cfg.personality = '';
        save();
        return ctx.panel('🎭 شخصية البوت', ['تم حذف الشخصية، رجعنا للأسلوب الافتراضي.']);
      }
      if (rest.length > 300) return errFrame('الوصف طويل، خله أقل من 300 حرف.', 'شخصية');
      ctx.cfg.personality = rest;
      save();
      return ctx.panel('🎭 شخصية البوت', [
        `${ORN.star} صار الوصف: ${rest}`,
        `${ORN.star} يُطبَّق على ردود الذكاء من الآن (${ctx.cfg.prefixes[0]}ذكاء)`
      ], {
        buttons: [{ id: 'cmd:ask', text: 'جرّب الذكاء' }]
      });
    }
  }
];
