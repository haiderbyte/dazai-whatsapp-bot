/**
 * ملف: src/plugins/plus.js
 * الوظيفة: إضافات 1.9.0 المستوحاة من مستودعين عربيين (bot-alsoltan-new-md
 *         وBot.medo) بأفكار معاد كتابتها بالكامل عربيًا وبإطارات البوت:
 *         - «.اذان [مدينة]»: مواقيت الصلاة اليوم (Aladhan API مجاني بلا مفتاح).
 *         - «.طقس [مدينة]»: حالة الطقس الحالية (wttr.in مجاني بلا مفتاح).
 *         - «.توقيت»: التوقيت الآن في أشهر المدن العربية والعالم.
 *         - «.صورته [@عضو]»: صورة الملف الشخصي لعضو في واتساب.
 *         - «.ثنائي تشفير|فك <نص>»: تحويل النص إلى أصفار وآحاد والعكس.
 *         - «.جيتهوب <كلمة>»: بحث المستودعات في GitHub.
 * إضافة 1.10.7: «.اذان/.صلاه» و«.طقس» على Dazai API أولًا، مع الرجوع
 *               للمصدر القديم (Aladhan / wttr.in) عند غياب المفتاح أو الفشل.
 */

import { DIVIDER, kv } from '../lib/frames.js';
import { normalizeArabic, normalizeDigits, formatNumber, truncate, jidUser } from '../lib/text.js';
import { dazaiGetFor, hasDazaiKey, notifyMissingKey } from '../lib/dazai-api.js';

/** يجلب JSON من رابط خارجي بمهلة وترويسات مناسبة */
async function getJson(url, { timeoutMs = 12000, headers = {} } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'user-agent': 'dazai-whatsapp-bot/1.9.0', accept: 'application/json', ...headers }
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** يحوّل وقت «HH:MM» 24 ساعة إلى 12 ساعة بنص عربي مختصر */
export function formatClock12(time24) {
  const m = String(time24 ?? '').match(/(\d{1,2}):(\d{2})/);
  if (!m) return String(time24 ?? '').trim() || '—';
  let hours = Number(m[1]);
  const minutes = m[2];
  const period = hours >= 12 ? 'م' : 'ص';
  hours %= 12;
  if (hours === 0) hours = 12;
  return `${hours}:${minutes} ${period}`;
}

/** يستخرج مواقيت الصلاة من رد Aladhan ويبني سطور العرض */
export function formatPrayerTimes(timings, city = '') {
  const pick = (key) => formatClock12(timings?.[key]);
  const lines = [
    `🕌 الفجر: ${pick('Fajr')}`,
    `🌅 الشروق: ${pick('Sunrise')}`,
    `☀️ الظهر: ${pick('Dhuhr')}`,
    `🌤️ العصر: ${pick('Asr')}`,
    `🌇 المغرب: ${pick('Maghrib')}`,
    `🌙 العشاء: ${pick('Isha')}`
  ];
  return { city: city || '', lines };
}

/** يستخرج ملخّص الطقس من رد wttr.in (format=j1) */
export function parseWeather(json) {
  const cur = json?.current_condition?.[0];
  if (!cur) return null;
  const area = json?.nearest_area?.[0];
  const place =
    area?.areaName?.[0]?.value ||
    area?.city?.[0]?.value ||
    cur?.localObsDateTime ||
    '';
  const desc =
    cur?.lang_ar?.[0]?.value ||
    cur?.weatherDesc?.[0]?.value ||
    '';
  return {
    place: String(place || '').trim(),
    desc: String(desc || '').trim(),
    tempC: String(cur?.temp_C ?? '—'),
    feelsC: String(cur?.FeelsLikeC ?? '—'),
    humidity: String(cur?.humidity ?? '—'),
    windKmph: String(cur?.windspeedKmph ?? '—')
  };
}

/** قائمة المدن لعرض التوقيت العالمي */
export const WORLD_CLOCKS = Object.freeze([
  ['صنعاء', 'Asia/Aden'],
  ['مكة', 'Asia/Riyadh'],
  ['دبي', 'Asia/Dubai'],
  ['القاهرة', 'Africa/Cairo'],
  ['بغداد', 'Asia/Baghdad'],
  ['إسطنبول', 'Europe/Istanbul'],
  ['لندن', 'Europe/London'],
  ['نيويورك', 'America/New_York'],
  ['طوكيو', 'Asia/Tokyo']
]);

/** يحسب الوقت الحالي لكل مدينة (HH:MM) اعتمادًا على Intl فقط */
export function worldTimes(date = new Date(), zones = WORLD_CLOCKS) {
  return zones.map(([name, zone]) => {
    let time = '—';
    try {
      time = new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        hourCycle: 'h23'
      }).format(date);
    } catch {
      time = '—';
    }
    return { name, zone, time };
  });
}

/** يحوّل نصًا (UTF-8) إلى أصفار وآحاد مفصولة بمسافات */
export function textToBinary(text) {
  const buf = Buffer.from(String(text ?? ''), 'utf8');
  return Array.from(buf)
    .map((byte) => byte.toString(2).padStart(8, '0'))
    .join(' ');
}

/** يفك أصفارًا وآحادًا إلى نص UTF-8؛ يرجع null إذا المدخل غير صالح */
export function binaryToText(binary) {
  const cleaned = String(binary ?? '').trim().replace(/[|,]/g, ' ');
  if (!cleaned || !/^[01\s]+$/.test(cleaned)) return null;
  const bits = cleaned.split(/\s+/).filter(Boolean);
  if (!bits.length || bits.some((b) => b.length !== 8)) return null;
  try {
    const bytes = bits.map((b) => parseInt(b, 2));
    return Buffer.from(bytes).toString('utf8');
  } catch {
    return null;
  }
}

/** يبني سطور نتائج بحث GitHub من رد API */
export function formatGithubResults(json, limit = 5) {
  const items = Array.isArray(json?.items) ? json.items.slice(0, limit) : [];
  return items.map((repo) => ({
    name: String(repo.full_name || ''),
    url: String(repo.html_url || ''),
    stars: Number(repo.stargazers_count || 0),
    description: truncate(String(repo.description || 'بلا وصف'), 120)
  }));
}

const failText = (what, err) => `تعذّر ${what}: ${truncate(String(err?.message || 'سبب غير معروف'), 80)}`;

export const plusCommands = [
  {
    id: 'prayer',
    name: 'اذان',
    aliases: ['الصلاه', 'الصلاة', 'صلاه', 'صلاة', 'مواقيت_الصلاه', 'مواقيت_الصلاة', 'prayer'],
    category: 'tools',
    description: 'مواقيت الصلاة اليوم لمدينة (الافتراضي صنعاء)',
    usage: '.اذان | .صلاه صنعاء | .اذان القاهرة، مصر',
    async run(ctx) {
      const raw = String(ctx.rest || '').trim();
      const parts = raw.split(/[،,]/).map((s) => s.trim()).filter(Boolean);
      const city = parts[0] || 'صنعاء';
      const country = parts[1] || 'اليمن';
      const dateMatch = raw.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      const date = dateMatch ? dateMatch[1] : undefined;

      // 1.10.7: Dazai API أولًا
      if (hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        const res = await dazaiGetFor(ctx, '/api/prayer', { city, country, date });
        if (res.ok && res.data?.timings) {
          const t = res.data.timings;
          const lines = [
            ...(res.data.date?.readable ? [kv('التاريخ', res.data.date.readable)] : []),
            `🕌 الفجر: ${formatClock12(t.fajr)}`,
            `🌅 الشروق: ${formatClock12(t.sunrise)}`,
            `☀️ الظهر: ${formatClock12(t.dhuhr)}`,
            `🌤️ العصر: ${formatClock12(t.asr)}`,
            `🌇 المغرب: ${formatClock12(t.maghrib)}`,
            `🌙 العشاء: ${formatClock12(t.isha)}`,
            DIVIDER,
            'المصدر: Dazai API'
          ];
          return ctx.panel(`🕌 مواقيت الصلاة — ${city}`, lines, {
            buttons: [{ id: 'cmd:menu', text: '📋 القائمة' }]
          });
        }
        ctx.logger?.warn?.({ err: res.error?.message }, 'فشل جلب مواقيت الصلاة من Dazai API، نجرب Aladhan');
      } else {
        await notifyMissingKey(ctx);
      }

      // الرجوع للمصدر القديم (Aladhan)
      try {
        const url = `https://api.aladhan.com/v1/timingsByCity?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}`;
        const json = await getJson(url);
        const timings = json?.data?.timings;
        if (!timings) throw new Error('ما وصلت المواقيت');
        const { lines } = formatPrayerTimes(timings, city);
        const dateReadable = json?.data?.date?.readable || '';
        return ctx.panel(`🕌 مواقيت الصلاة — ${city}`, [
          ...(dateReadable ? [kv('التاريخ', dateReadable)] : []),
          ...lines,
          DIVIDER,
          'المصدر: Aladhan (حسب تقويم المدينة)'
        ], {
          buttons: [{ id: 'cmd:menu', text: '📋 القائمة' }]
        });
      } catch (err) {
        return ctx.reply(failText('جلب مواقيت الصلاة', err));
      }
    }
  },
  {
    id: 'weather',
    name: 'طقس',
    aliases: ['الطقس', 'الجو', 'حاله_الطقس', 'weather'],
    category: 'tools',
    description: 'حالة الطقس الحالية لمدينة (الافتراضي صنعاء)',
    usage: '.طقس | .طقس صنعاء',
    async run(ctx) {
      const city = String(ctx.rest || '').trim() || 'صنعاء';

      // 1.10.7: Dazai API أولًا
      if (hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        const res = await dazaiGetFor(ctx, '/api/weather', { city });
        const w = res.ok ? res.data : null;
        if (w?.current) {
          const cur = w.current;
          const place = w.location?.city || city;
          const day = Array.isArray(w.forecast) && w.forecast.length ? w.forecast[0] : null;
          const lines = [
            kv('الحالة', cur.description || '—'),
            kv('الحرارة', `${cur.tempC ?? '—'}°م`),
            kv('الإحساس', `${cur.feelsLikeC ?? '—'}°م`),
            kv('الرطوبة', `${cur.humidity ?? '—'}%`),
            kv('الرياح', `${cur.windKmph ?? '—'} كم/س`)
          ];
          if (day && (day.minC != null || day.maxC != null)) {
            lines.push(DIVIDER, `غدًا: ${day.minC ?? '—'}°–${day.maxC ?? '—'}°${day.description ? ` — ${day.description}` : ''}`);
          }
          return ctx.panel(`🌤️ الطقس — ${place}`, lines, {
            buttons: [{ id: 'cmd:menu', text: '📋 القائمة' }]
          });
        }
        ctx.logger?.warn?.({ err: res.error?.message }, 'فشل جلب الطقس من Dazai API، نجرب wttr.in');
      } else {
        await notifyMissingKey(ctx);
      }

      // الرجوع للمصدر القديم (wttr.in)
      try {
        const url = `https://wttr.in/${encodeURIComponent(city)}?format=j1&lang=ar`;
        const json = await getJson(url);
        const w = parseWeather(json);
        if (!w) throw new Error('ما وصلت بيانات الطقس');
        return ctx.panel(`🌤️ الطقس — ${w.place || city}`, [
          kv('الحالة', w.desc || '—'),
          kv('الحرارة', `${w.tempC}°م`),
          kv('الإحساس', `${w.feelsC}°م`),
          kv('الرطوبة', `${w.humidity}%`),
          kv('الرياح', `${w.windKmph} كم/س`)
        ], {
          buttons: [{ id: 'cmd:menu', text: '📋 القائمة' }]
        });
      } catch (err) {
        return ctx.reply(failText('جلب الطقس', err));
      }
    }
  },
  {
    id: 'worldTime',
    name: 'توقيت',
    aliases: ['التوقيت', 'توقيت_العالم', 'توقيت_الدول', 'worldtime'],
    category: 'tools',
    description: 'التوقيت الآن في أشهر المدن العربية والعالم',
    usage: '.توقيت',
    async run(ctx) {
      const list = worldTimes(new Date(ctx.now ? ctx.now() : Date.now()));
      return ctx.panel('🌍 التوقيت حول العالم', list.map((w) => `${w.name}: ${w.time}`), {
        buttons: [{ id: 'cmd:time', text: '📋 وقتي' }]
      });
    }
  },
  {
    id: 'pic',
    name: 'صورته',
    aliases: ['صورتها', 'صوره_العضو', 'الصوره_الشخصيه', 'profilepic'],
    category: 'tools',
    description: 'صورة الملف الشخصي لعضو (أشِر عليه أو رد على رسالته)',
    usage: '.صورته | .صورته @عضو',
    async run(ctx) {
      const who = ctx.mentions?.[0] || ctx.quotedSender || ctx.quotedParticipant || ctx.sender;
      if (!who) return ctx.reply('أشر على عضو أو رد على رسالته: .صورته');
      let url = '';
      try {
        url = await ctx.sock?.profilePictureUrl?.(who, 'image');
      } catch {
        url = '';
      }
      if (!url) return ctx.reply('ما لقيت صورة شخصية ظاهرة لهذا العضو.');
      const mm = ctx.memberMention ? ctx.memberMention(who) : { text: `@${jidUser(who)}`, jids: [who] };
      const caption = `🖼️ صورة ${mm.text}`;
      try {
        await ctx.outbound.send(ctx.jid, { image: { url }, caption }, { quoted: ctx.msg, mentions: mm.jids });
        return null;
      } catch (err) {
        return ctx.reply(failText('إرسال الصورة', err));
      }
    }
  },
  {
    id: 'binary',
    name: 'ثنائي',
    aliases: ['فك_شفره', 'فك_شفرة', 'تشفير_ثنائي', 'binary'],
    category: 'tools',
    description: 'تحويل النص إلى أصفار وآحاد (عد ثنائي) وفكّه',
    usage: '.ثنائي تشفير مرحبا | .ثنائي فك 01001101...',
    async run(ctx) {
      const first = normalizeArabic(ctx.args?.[0] || '');
      const decode = ['فك', 'فك الشفره', 'فك الشفرة', 'فك_شفره', 'decode'].includes(first);
      const encode = ['تشفير', 'ثنائي', 'encode'].includes(first);
      const payload = decode || encode ? String(ctx.rest || '').replace(/^\S+\s*/, '').trim() : String(ctx.rest || '').trim();
      if (!payload) {
        return ctx.reply('الصيغة: .ثنائي تشفير <نص> | .ثنائي فك <أصفار وآحاد>');
      }
      if (decode) {
        const out = binaryToText(payload);
        if (out === null) return ctx.reply('الشفرة غير صالحة — لازم أصفار وآحاد كل حرف 8 خانات مفصولة بمسافات.');
        return ctx.panel('🔓 فك العد الثنائي', [`الناتج: ${truncate(out, 800)}`], {
          buttons: [{ id: 'cmd:binary', text: '📋 تشفير جديد' }]
        });
      }
      const out = textToBinary(payload);
      return ctx.panel('🧮 العد الثنائي', [
        `النص: ${truncate(payload, 120)}`,
        `الشفرة: ${truncate(out, 900)}`
      ], {
        buttons: [{ id: 'cmd:menu', text: '📋 القائمة' }]
      });
    }
  },
  {
    id: 'githubSearch',
    name: 'جيتهوب',
    aliases: ['github', 'بحث_جيتهوب', 'مستودعات', 'reposearch'],
    category: 'tools',
    description: 'بحث مستودعات GitHub بالاسم أو الكلمة',
    usage: '.جيتهوب <كلمة>',
    async run(ctx) {
      const q = String(ctx.rest || '').trim();
      if (!q) return ctx.reply('اكتب كلمة البحث: .جيتهوب whatsapp bot');
      try {
        const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=5`;
        const json = await getJson(url, { headers: { accept: 'application/vnd.github+json' } });
        const results = formatGithubResults(json, 5);
        if (!results.length) return ctx.reply(`ما لقيت مستودعات لـ «${q}».`);
        const lines = [];
        for (const r of results) {
          lines.push(`✦ ${r.name} — ⭐ ${formatNumber(r.stars)}`);
          lines.push(`  ${r.description}`);
          lines.push(`  ${r.url}`);
        }
        return ctx.panel(`🐙 نتائج GitHub — ${truncate(q, 40)}`, lines, {
          buttons: [{ id: 'cmd:githubSearch', text: '📋 بحث آخر' }]
        });
      } catch (err) {
        return ctx.reply(failText('بحث GitHub', err));
      }
    }
  }
];

export { normalizeDigits };
