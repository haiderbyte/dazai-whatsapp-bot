/**
 * ملف: src/plugins/about.js
 * الوظيفة: أوامر الهوية والإعداد الشخصي:
 *   - «.المطور»: بطاقة مطوّر البوت (نص مع externalAdReply + أزرار نسخ الرقم
 *     وفتح واتساب مباشر) متاحة للجميع، مع اقتباس DAZAI VERIFIED.
 *   - «.شخصيه»: تحديد شخصية ردود الذكاء أو عرضها/مسحها (للمالك فقط).
 *
 * ملاحظة: في 1.5.0 انتقل هذان الأمران من plugins/owner.js إلى هنا ليكون
 * «.المطور» متاحًا للجميع بدل أن يكون مقصورًا على المالك.
 * إضافة 1.10.15: «.المطور» صار بطاقة نصية مع externalAdReply ثم رسالة تفاعلية
 *   بأزرار cta_copy (نسخ رقم المطور) و cta_url (واتساب مباشر) — بكود المالك.
 */

import { DEVELOPER, DIVIDER, kv, ORN, errFrame } from '../lib/frames.js';
import { formatUptime } from '../lib/tools.js';
import { normalizeArabic } from '../lib/text.js';
import { maskPhone } from '../lib/permissions.js';
import { BOT_CONTACT, contactDigits } from '../lib/contact.js';
import { buildVerifiedQuote, verifiedQuoteContext } from '../lib/verified-quote.js';
import { generateWAMessageFromContent } from '../lib/baileys.js';

/** بيانات بطاقة المطوّر الجديدة (1.10.15) */
export const DEVELOPER_CARD = Object.freeze({
  title: '𝐃𝐀𝐙𝐀𝐈 $',
  body: '𝐃𝐀𝐙𝐀𝐈 $',
  thumbnailUrl: 'https://files.catbox.moe/8trwrw.jpg',
  sourceUrl: 'https://wa.me/967778668253',
  phone: '967778668253'
});

/** نص بطاقة المطوّر */
export function buildDeveloperText() {
  return [
    `👨‍💻 *المطور*`,
    `${ORN.star} الاسم: ${DEVELOPER.name} (${DEVELOPER.handle})`,
    `${ORN.star} الرقم: +${DEVELOPER_CARD.phone}`,
    `${ORN.star} GitHub: ${DEVELOPER.github}`,
    `${ORN.star} البوت: دزاري`,
    DIVIDER,
    `للتواصل المباشر: https://wa.me/${DEVELOPER_CARD.phone}`
  ].join('\n');
}

/**
 * محتوى الرسالة الأولى لـ«.المطور»: نص مع externalAdReply مقتبسًا على
 * اقتباس DAZAI VERIFIED (contextInfo مبنية يدويًا حتى لا يتعارض الاقتباس).
 */
export function buildDeveloperTextContent(now = Date.now(), participant = '0@s.whatsapp.net') {
  return {
    text: buildDeveloperText(),
    contextInfo: {
      ...verifiedQuoteContext(now, participant),
      externalAdReply: {
        title: DEVELOPER_CARD.title,
        body: DEVELOPER_CARD.body,
        thumbnailUrl: DEVELOPER_CARD.thumbnailUrl,
        sourceUrl: DEVELOPER_CARD.sourceUrl,
        mediaType: 1,
        showAdAttribution: true,
        renderLargerThumbnail: true
      }
    }
  };
}

/** أزرار الرسالة التفاعلية (nativeFlow): نسخ رقم المطور + واتساب مباشر */
export function buildDeveloperButtons() {
  return [
    {
      name: 'cta_copy',
      buttonParamsJson: JSON.stringify({
        display_text: '📋 نسخ رقم المطور',
        copy_code: DEVELOPER_CARD.phone
      })
    },
    {
      name: 'cta_url',
      buttonParamsJson: JSON.stringify({
        display_text: '📞 واتساب مباشر',
        url: DEVELOPER_CARD.sourceUrl,
        merchant_url: DEVELOPER_CARD.sourceUrl
      })
    }
  ];
}

/** رسالة interactiveMessage (nativeFlowMessage) الخاصة بأزرار المطور */
export function buildDeveloperInteractiveMessage(now = Date.now(), participant = '0@s.whatsapp.net') {
  return {
    body: { text: `📱 رقم المطور: +${DEVELOPER_CARD.phone}\nاضغط لنسخ الرقم أو فتح واتساب مباشرة.` },
    footer: { text: 'دزاري' },
    header: { title: '👨‍💻 المطور', hasMediaAttachment: false },
    contextInfo: verifiedQuoteContext(now, participant),
    nativeFlowMessage: { buttons: buildDeveloperButtons() }
  };
}

/** المحتوى الكامل المرسل عبر relayMessage (يغلّف interactiveMessage داخل viewOnceMessage كما في كود المالك) */
export function buildDeveloperInteractiveContent(now = Date.now(), participant = '0@s.whatsapp.net') {
  return {
    viewOnceMessage: {
      message: {
        interactiveMessage: buildDeveloperInteractiveMessage(now, participant)
      }
    }
  };
}

export const aboutCommands = [
  {
    id: 'developer',
    name: 'المطور',
    aliases: ['المطور', 'مطور', 'المالك', 'owner', 'creator', 'dev'],
    category: 'general',
    description: 'بطاقة مطوّر البوت ورقمه (متاح للجميع)',
    usage: '.المطور',
    async run(ctx) {
      const jid = ctx.jid || ctx.sender;
      const outbound = ctx.outbound;
      // توافق مع الاختبارات القديمة: لو ما فيه طبقة إرسال نستخدم بطاقة جهة الاتصال
      if (!outbound && typeof ctx.sendContact === 'function') {
        await ctx.sendContact({ name: BOT_CONTACT.name, phone: BOT_CONTACT.phone });
        return null;
      }
      const botJid = ctx.botJid || ctx.sock?.user?.id || '0@s.whatsapp.net';
      // الرسالة الأولى: نص مع externalAdReply على اقتباس DAZAI VERIFIED
      const textContent = buildDeveloperTextContent(Date.now(), botJid);
      let sentFirst = false;
      if (outbound && typeof outbound.send === 'function' && jid) {
        try {
          await outbound.send(jid, textContent, { noVerify: true });
          sentFirst = true;
        } catch {
          // نجرب البديل النصي
        }
      }
      if (!sentFirst && typeof ctx.reply === 'function') {
        await ctx.reply(buildDeveloperText());
      }

      // الرسالة الثانية: أزرار تفاعلية (cta_copy لنسخ الرقم + cta_url لواتساب)
      const interactive = buildDeveloperInteractiveContent(Date.now(), botJid);
      const relay = ctx.sock?.relayMessage;
      if (typeof relay === 'function' && outbound && typeof outbound._enqueue === 'function') {
        return outbound._enqueue(async () => {
          const built =
            typeof generateWAMessageFromContent === 'function'
              ? generateWAMessageFromContent(jid, interactive, { userJid: ctx.botJid || ctx.sock?.user?.id })
              : { message: interactive, key: { id: `DAZAI-DEV-${Date.now()}` } };
          await relay(jid, built.message, { messageId: built.key?.id });
          return built;
        });
      }
      if (typeof relay === 'function') {
        const built =
          typeof generateWAMessageFromContent === 'function'
            ? generateWAMessageFromContent(jid, interactive, { userJid: ctx.botJid || ctx.sock?.user?.id })
            : { message: interactive, key: { id: `DAZAI-DEV-${Date.now()}` } };
        await relay(jid, built.message, { messageId: built.key?.id });
        return built;
      }
      // بديل: إرسال interactiveMessage عبر الإرسال العادي (السياق في مستوى المحتوى
      // لأن buildInteractiveContent لا ينقل contextInfo الداخلي للرسالة التفاعلية)
      if (outbound && typeof outbound.send === 'function' && jid) {
        try {
          const now = Date.now();
          const quoteCtx = verifiedQuoteContext(now, botJid);
          await outbound.send(
            jid,
            { interactive: buildDeveloperInteractiveMessage(now, botJid), contextInfo: quoteCtx },
            { noVerify: true }
          );
          return null;
        } catch {
          // نكمل برسالة نصية مختصرة
        }
      }
      if (typeof ctx.reply === 'function' && sentFirst) {
        await ctx.reply(`📋 رقم المطور: ${DEVELOPER_CARD.phone}\nhttps://wa.me/${DEVELOPER_CARD.phone}`);
      }
      return null;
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
            { id: 'cmd:settings', text: '📋 الإعدادات' },
            { id: 'cmd:ask', text: '📋 جرّب الذكاء' }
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
        buttons: [{ id: 'cmd:ask', text: '📋 جرّب الذكاء' }]
      });
    }
  }
];

// مراجع محفوظة للتوافق مع الاختبارات القديمة
export { BOT_CONTACT, contactDigits, buildVerifiedQuote, formatUptime, kv, maskPhone };
