/**
 * ملف: src/plugins/tools.js
 * الوظيفة: أوامر الأدوات: الوقت والتاريخ (ميلادي/هجري)، الحاسبة الآمنة،
 *         مورس (تشفير/فك)، عكس النص، إحصاء النص، معلومات البوت، رابط واتساب.
 */

import { DIVIDER, DEVELOPER, BRAND } from '../lib/frames.js';
import { safeCalc } from '../lib/calc.js';
import {
  reverseText,
  countText,
  morseEncode,
  morseDecode,
  formatTimeInfo,
  formatUptime,
  normalizePhone
} from '../lib/tools.js';
import { normalizeArabic } from '../lib/text.js';

export const toolsCommands = [
  {
    id: 'time',
    name: 'وقت',
    aliases: ['تاريخ', 'الساعه', 'الساعة', 'time', 'date'],
    category: 'tools',
    description: 'الوقت والتاريخ الميلادي والهجري',
    usage: '.وقت',
    async run(ctx) {
      const tz = ctx.cfg.timezone || 'Asia/Aden';
      const info = formatTimeInfo(new Date(ctx.now()), tz);
      const lines = [
        `🕐 الوقت: ${info.time}`,
        `📅 اليوم: ${info.weekday}`,
        `🗓️ ميلادي: ${info.gregorian}`,
        info.hijri ? `🌙 هجري: ${info.hijri}` : null,
        `🌍 المنطقة: ${info.timeZone}`
      ].filter(Boolean);
      return ctx.panel('⏰ الوقت والتاريخ', lines, {
        buttons: [{ id: 'cmd:time', text: 'تحديث' }]
      });
    }
  },
  {
    id: 'calc',
    name: 'حاسبه',
    aliases: ['حاسبة', 'احسب', 'calc'],
    category: 'tools',
    description: 'حاسبة آمنة للعمليات الحسابية',
    usage: '.حاسبه 12*(3+4)',
    async run(ctx) {
      if (!ctx.rest) {
        return ctx.reply('╭༺═━━━⌬〔 ✦ 🧮 حاسبة ✦ 〕⌬━━━═༻╮\n┃ • اكتب العملية بعد الأمر\n┃ • مثال: .حاسبه 12*(3+4)\n┃ • تدعم + - × ÷ % ^ ( )\n╰༺═━━━⌬〔 ↗ محمد • haiderbyte ↙ 〕⌬━━━═༻╯');
      }
      const res = safeCalc(ctx.rest);
      if (!res.ok) {
        return ctx.reply(`╭༺═━━━⌬〔 ✦ 🧮 حاسبة ✦ 〕⌬━━━═༻╮\n┃ • ⚠️ ${res.error}\n┃ • الأرقام والعمليات فقط مسموحة\n╰༺═━━━⌬〔 ↗ محمد • haiderbyte ↙ 〕⌬━━━═༻╯`);
      }
      return ctx.panel('🧮 النتيجة', [`العملية: ${ctx.rest}`, `الناتج: ${res.value}`], {
        buttons: [{ id: 'cmd:menu', text: 'الأوامر' }]
      });
    }
  },
  {
    id: 'morse',
    name: 'مورس',
    aliases: ['morse'],
    category: 'tools',
    description: 'تشفير/فك شفرة مورس (حروف لاتينية وأرقام)',
    usage: '.مورس تشفير hello | .مورس فك .... . .-.. .-.. ---',
    async run(ctx) {
      const mode = normalizeArabic(ctx.args[0] || '');
      const payload = ctx.args.slice(1).join(' ').trim() || ctx.rest;
      if (!mode || !payload) {
        return ctx.reply('╭༺═━━━⌬〔 ✦ 📡 مورس ✦ 〕⌬━━━═༻╮\n┃ • تشفير: .مورس تشفير hello\n┃ • فك: .مورس فك .... . .-.. .-.. ---\n╰༺═━━━⌬〔 ↗ محمد • haiderbyte ↙ 〕⌬━━━═༻╯');
      }
      if (mode === 'تشفير' || mode === 'encode') {
        const res = morseEncode(payload);
        if (!res.ok) return ctx.reply(`╭༺═━━━⌬〔 ✦ ⚠️ مورس ✦ 〕⌬━━━═༻╮\n┃ • ${res.error}\n╰༺═━━━⌬〔 ↗ محمد • haiderbyte ↙ 〕⌬━━━═༻╯`);
        return ctx.panel('📡 مورس', [`النص: ${payload}`, DIVIDER, res.value], {
          buttons: [{ id: 'cmd:morse', text: 'مورس آخر' }]
        });
      }
      if (mode === 'فك' || mode === 'decode') {
        const res = morseDecode(payload);
        if (!res.ok) return ctx.reply(`╭༺═━━━⌬〔 ✦ ⚠️ مورس ✦ 〕⌬━━━═༻╮\n┃ • ${res.error}\n╰༺═━━━⌬〔 ↗ محمد • haiderbyte ↙ 〕⌬━━━═༻╯`);
        return ctx.panel('📡 مورس', [`المفكوك: ${res.value}`], {
          buttons: [{ id: 'cmd:morse', text: 'مورس آخر' }]
        });
      }
      return ctx.reply('اكتب: .مورس تشفير <نص> أو .مورس فك <شفرة>');
    }
  },
  {
    id: 'reverse',
    name: 'عكس',
    aliases: ['عكس_النص', 'reverse'],
    category: 'tools',
    description: 'يعكس حروف النص',
    usage: '.عكس مرحبا',
    async run(ctx) {
      if (!ctx.rest) return ctx.reply('اكتب النص بعد الأمر: .عكس مرحبا');
      const out = reverseText(ctx.rest);
      return ctx.panel('🔁 عكس النص', [`الأصل: ${ctx.rest}`, `المعكوس: ${out}`], {
        buttons: [{ id: 'cmd:reverse', text: 'مرة ثانية' }]
      });
    }
  },
  {
    id: 'stats',
    name: 'احصاء',
    aliases: ['إحصاء', 'عدد_الكلمات', 'stats'],
    category: 'tools',
    description: 'عدد الكلمات والأحرف والأسطر في نص',
    usage: '.احصاء النص هنا',
    async run(ctx) {
      if (!ctx.rest) return ctx.reply('اكتب النص بعد الأمر: .احصاء مرحبا بالعالم');
      const c = countText(ctx.rest);
      return ctx.panel('📊 إحصاء النص', [
        `الكلمات: ${c.words}`,
        `الأحرف: ${c.chars}`,
        `الأسطر: ${c.lines}`
      ], {
        buttons: [{ id: 'cmd:menu', text: 'الأوامر' }]
      });
    }
  },
  {
    id: 'info',
    name: 'معلومات',
    aliases: ['عن_البوت', 'info', 'botinfo', 'infobot'],
    category: 'tools',
    description: 'معلومات عن البوت ونسخته ومطوّره',
    usage: '.معلومات',
    async run(ctx) {
      const mem = process.memoryUsage();
      const memMb = Math.round(mem.rss / 1024 / 1024);
      const up = formatUptime(ctx.runtime?.startedAt);
      const lines = [
        `🤖 الاسم: ${ctx.cfg.botName}`,
        `👨‍💻 المطوّر: ${DEVELOPER.name} (${DEVELOPER.handle})`,
        `🔗 ${DEVELOPER.github}`,
        `🏷️ النسخة: ${ctx.cfg.version || '1.0.0'}`,
        `⏱️ التشغيل: ${up}`,
        `🟢 الاتصال: ${ctx.runtime?.connected ? 'متصل ✅' : 'غير متصل ❌'}`,
        `🧠 الذكاء: ${ctx.cfg.ai?.enabled ? 'مفعّل ✅' : 'متوقف ❌'}`,
        `💾 الذاكرة: ${memMb} ميجا`,
        `⚙️ Node: ${process.version}`
      ];
      return ctx.panel('ℹ️ معلومات البوت', lines, {
        buttons: [
          { id: 'cmd:help', text: 'المساعدة' },
          { id: 'cmd:menu', text: 'الأوامر' }
        ]
      });
    }
  },
  {
    id: 'waLink',
    name: 'واتساب',
    aliases: ['رابط_واتساب', 'walink'],
    category: 'tools',
    description: 'يصنع رابط محادثة واتساب من رقم',
    usage: '.واتساب 967778668253',
    async run(ctx) {
      const phone = normalizePhone(ctx.rest || ctx.args[0]);
      if (!phone) return ctx.reply('اكتب رقمًا دوليًا صحيحًا بدون +: .واتساب 967778668253');
      const url = `https://wa.me/${phone}`;
      return ctx.reply(
        `╭༺═━━━⌬〔 ✦ 🔗 رابط واتساب ✦ 〕⌬━━━═༻╮\n┃ • الرقم: +${phone}\n┃ • الرابط: ${url}\n╰༺═━━━⌬〔 ↗ ${BRAND} ↙ 〕⌬━━━═༻╯`
      );
    }
  }
];
