/**
 * ملف: src/plugins/tools.js
 * الوظيفة: أوامر الأدوات: الوقت والتاريخ (ميلادي/هجري)، الحاسبة الآمنة،
 *         مورس (تشفير/فك)، عكس النص، إحصاء النص، معلومات البوت، رابط واتساب،
 *         وتنزيل الوسائط من تيك توك وإنستغرام وبينترست ويوتيوب وفيسبوك.
 */

import { DIVIDER, DEVELOPER, BRAND, errFrame } from '../lib/frames.js';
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
import { normalizeArabic, formatNumber, truncate } from '../lib/text.js';
import { detectPlatform, runPlatformDownload, STELLAR_CMD_PLATFORMS } from './downloads.js';

/**
 * يحلل نص التذكير: «10 دقائق اسبح» أو «ساعتين راجع» أو «يوم عند الطبيب».
 * يرجع { delayMs, dueAt, note } أو null.
 */
export function parseReminderSpec(text, now = Date.now()) {
  const s = normalizeArabic(String(text ?? '').trim());
  if (!s) return null;
  const units = {
    ثانيه: 1000,
    ثواني: 1000,
    ث: 1000,
    دقيقه: 60000,
    دقائق: 60000,
    دقايق: 60000,
    د: 60000,
    ساعه: 3600000,
    ساعات: 3600000,
    س: 3600000,
    يوم: 86400000,
    ايام: 86400000,
    'أيام': 86400000
  };
  let delayMs = 0;
  let note = '';
  const num = s.match(/^(?:بعد\s+)?(\d+)\s*(ثانيه|ثواني|ث|دقيقه|دقائق|دقايق|د|ساعه|ساعات|س|يوم|ايام|أيام)\s*(.*)$/i);
  if (num) {
    const unit = normalizeArabic(num[2]).replace('ة', 'ه');
    const key = Object.keys(units).find((u) => normalizeArabic(u).replace('ة', 'ه') === unit);
    if (!key) return null;
    delayMs = Number(num[1]) * units[key];
    note = (num[3] || '').trim();
  } else {
    const word = s.match(/^(?:بعد\s+)?(ساعه|ساعتين|نص\s+ساعه|يوم|يومين|ربع\s+ساعه)\s*(.*)$/i);
    if (!word) return null;
    const w = normalizeArabic(word[1]);
    if (w === 'ساعه') delayMs = 3600000;
    else if (w === 'ساعتين') delayMs = 7200000;
    else if (w === 'نص ساعه') delayMs = 1800000;
    else if (w === 'ربع ساعه') delayMs = 900000;
    else if (w === 'يوم') delayMs = 86400000;
    else if (w === 'يومين') delayMs = 172800000;
    note = (word[2] || '').trim();
  }
  if (!Number.isFinite(delayMs) || delayMs <= 0) return null;
  delayMs = Math.min(delayMs, 30 * 86400000);
  return { delayMs, dueAt: now + delayMs, note: note || 'تذكير' };
}

export const toolsCommands = [
  {
    id: 'time',
    name: 'وقت',
    aliases: ['تاريخ', 'الساعه', 'الساعة', 'الوقت', 'كم_الساعه', 'كم_الساعة', 'وش_الوقت', 'time', 'date'],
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
    aliases: ['حاسبة', 'احسب', 'احسبلي', 'حسبه', 'calc'],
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
        `🧩 المزوّدات الاحتياطية: ${ctx.cfg.providers?.enabled !== false ? 'مفعّلة ✅' : 'متوقفة ❌'}`,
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
  },
  {
    id: 'download',
    name: 'تحميل',
    aliases: ['نزل', 'dl', 'download'],
    category: 'tools',
    description: 'تنزيل فيديو/صور من تيك توك وإنستغرام وبينترست ويوتيوب وفيسبوك (يكتشف المنصّة من الرابط)',
    usage: '.تحميل <رابط> | .تحميل صوت <رابط يوتيوب>',
    async run(ctx) {
      const raw = String(ctx.rest || '').trim();
      if (!raw) {
        return ctx.reply(`اكتب رابطًا بعد الأمر، مثال: ${ctx.cfg.prefixes[0]}تحميل https://vt.tiktok.com/xxxx`);
      }
      const first = normalizeArabic(ctx.args[0] || '');
      let media = null;
      let linkPart = raw;
      if (['صوت', 'اغنيه', 'audio', 'mp3'].includes(first)) {
        media = 'audio';
        linkPart = ctx.args.slice(1).join(' ').trim();
      } else if (['فيديو', 'video', 'mp4'].includes(first)) {
        media = 'video';
        linkPart = ctx.args.slice(1).join(' ').trim();
      }
      const match = linkPart.match(/https?:\/\/\S+/i);
      const link = match ? match[0] : '';
      if (!link) {
        return ctx.reply(`اكتب رابطًا صحيحًا بعد الأمر، مثال: ${ctx.cfg.prefixes[0]}تحميل https://fb.watch/xxxx`);
      }
      // تيك توك وإنستغرام وبينترست تروح لمزوّد Stellar (src/plugins/downloads.js)
      const platform = detectPlatform(link);
      if (platform && STELLAR_CMD_PLATFORMS.includes(platform)) {
        return runPlatformDownload(ctx, link, { platformHint: platform });
      }
      const isYouTube = platform === 'youtube' || /(?:youtube\.com|youtu\.be)/i.test(link);
      const isFacebook = platform === 'facebook' || /(?:facebook\.com|fb\.watch|fb\.com)/i.test(link);
      if (!isYouTube && !isFacebook) {
        return ctx.reply('الروابط المدعومة: تيك توك، إنستغرام، بينترست، يوتيوب، وفيسبوك.');
      }
      const kind = isFacebook ? 'facebook' : media === 'audio' ? 'youtube-audio' : 'youtube-video';
      await ctx.outbound.typing(ctx.jid);
      try {
        const out = await ctx.ai.download({ url: link, kind });
        if (kind === 'youtube-audio') {
          await ctx.outbound.send(
            ctx.jid,
            { audio: { url: out.url }, mimetype: 'audio/mpeg' },
            { quoted: ctx.msg }
          );
        } else {
          await ctx.outbound.send(
            ctx.jid,
            { video: { url: out.url }, mimetype: 'video/mp4', caption: '📥 تحميل جاهز' },
            { quoted: ctx.msg }
          );
        }
        return null;
      } catch (err) {
        ctx.logger?.warn?.({ err: err?.message }, 'فشل التحميل');
        const message =
          err?.code === 'download_unavailable'
            ? err.message
            : 'تعذّر تنزيل هذا الرابط حاليًا، جرّب رابطًا آخر أو بعد شوي.';
        return ctx.reply(errFrame(message, 'تحميل'));
      }
    }
  },
  {
    id: 'messages',
    name: 'رسايل',
    aliases: ['الرسائل', 'رسائل', 'احصائيات_الرسائل', 'messages'],
    category: 'tools',
    description: 'إحصائيات الرسائل التي عالجها البوت',
    usage: '.رسايل',
    async run(ctx) {
      const stats = ctx.runtime?.stats || {};
      const up = formatUptime(ctx.runtime?.startedAt);
      return ctx.panel('📨 إحصائيات الرسائل', [
        `الرسائل المعالجة: ${formatNumber(stats.messagesHandled || 0)}`,
        `الحالات المقروءة: ${formatNumber(stats.statusesSeen || 0)}`,
        `مدة التشغيل: ${up}`,
        `الاتصال: ${ctx.runtime?.connected ? 'متصل ✅' : 'غير متصل ❌'}`
      ]);
    }
  },
  {
    id: 'server',
    name: 'سرفر',
    aliases: ['السيرفر', 'سيرفر', 'النظام', 'server'],
    category: 'tools',
    description: 'معلومات السيرفر والذاكرة والتشغيل',
    usage: '.سرفر',
    async run(ctx) {
      const mem = process.memoryUsage();
      const memMb = Math.round(mem.rss / 1024 / 1024);
      const heapMb = Math.round(mem.heapUsed / 1024 / 1024);
      return ctx.panel('🖥️ معلومات السيرفر', [
        `النظام: ${process.platform} ${process.arch}`,
        `Node: ${process.version}`,
        `الذاكرة: ${memMb} ميجا (هيب ${heapMb} ميجا)`,
        `مدة التشغيل: ${formatUptime(ctx.runtime?.startedAt)}`,
        `وقت المعالجة: ${formatNumber(Math.max(0, Date.now() - ctx.receivedAt))} مللي ثانية`
      ]);
    }
  },
  {
    id: 'statuses',
    name: 'الحالات',
    aliases: ['الحالة', 'حالات', 'statuses'],
    category: 'tools',
    description: 'حالة تفاعل الحالات وعدد الحالات المقروءة',
    usage: '.الحالات',
    async run(ctx) {
      const stats = ctx.runtime?.stats || {};
      return ctx.panel('👁️ الحالات', [
        `تفاعل الحالات: ${ctx.cfg.statusReact ? '🟢 مفعّل' : '🔴 متوقف'}`,
        `الإيموجي: ${ctx.cfg.statusEmoji || '🔥'}`,
        `الحالات المقروءة: ${formatNumber(stats.statusesSeen || 0)}`
      ]);
    }
  },
  {
    id: 'remind',
    name: 'ذكرني',
    aliases: ['فكرني', 'تذكير', 'تذكيري', 'remind'],
    category: 'tools',
    description: 'يذكّرك بشيء بعد وقت: .ذكرني 10 دقائق اسبح | .ذكرني يوم عند الطبيب',
    usage: '.ذكرني 10 دقائق اسبح',
    async run(ctx) {
      const spec = parseReminderSpec(ctx.rest, ctx.now());
      if (!spec) {
        return ctx.reply('الصيغة: .ذكرني 10 دقائق شيء | .ذكرني ساعة شيء | .ذكرني يوم شيء');
      }
      const runtime = ctx.runtime;
      if (!runtime) return ctx.reply('التذكير غير متاح حاليًا.');
      if (!runtime.reminders) runtime.reminders = new Map();
      const id = `rem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const timer = setTimeout(async () => {
        try {
          await ctx.outbound.sendText(ctx.jid, `⏰ تذكير: ${spec.note}`, {});
        } catch {
          // تجاهل فشل الإرسال
        }
        runtime.reminders.delete(id);
      }, spec.delayMs);
      timer.unref?.();
      runtime.reminders.set(id, { timer, jid: ctx.jid, note: spec.note, dueAt: spec.dueAt });
      const minutes = Math.round(spec.delayMs / 60000);
      const when = minutes < 60 ? `${Math.max(1, minutes)} دقيقة` : `${Math.round(minutes / 60)} ساعة`;
      return ctx.panel('⏰ تم ضبط التذكير', [
        `التذكير: ${truncate(spec.note, 120)}`,
        `بعد: ${when}`,
        `الموعد: ${new Date(spec.dueAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}`
      ]);
    }
  }
];
