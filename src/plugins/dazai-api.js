/**
 * ملف: src/plugins/dazai-api.js
 * الوظيفة: أوامر 1.10.7 المربوطة بـ Dazai API الخاص بالمالك
 *         (https://dazai-api.vercel.app): قرآن، عملات، ذهب، كريبتو، أخبار،
 *         كتب، معنى، صور عشوائية/قطط/كلاب/أنمي/ميم، QR، لون، عمر، IP، دومين،
 *         هاش، اختصار رابط. المفتاح من DAZAI_API_KEY (config.dazaiApiKey)،
 *         وإذا كان ناقصًا تظهر رسالة عربية واضحة للمالك.
 */

import { DIVIDER, errFrame, kv } from '../lib/frames.js';
import { normalizeArabic, normalizeDigits, truncate } from '../lib/text.js';
import {
  dazaiErrorText,
  dazaiGetFor,
  hasDazaiKey,
  missingKeyMessage
} from '../lib/dazai-api.js';

/** أسماء السور الـ114 بالترتيب (لتحويل «البقرة 255» إلى 2:255) */
export const SURAH_NAMES = [
  'الفاتحة', 'البقرة', 'آل عمران', 'النساء', 'المائدة', 'الأنعام', 'الأعراف', 'الأنفال', 'التوبة', 'يونس',
  'هود', 'يوسف', 'الرعد', 'إبراهيم', 'الحجر', 'النحل', 'الإسراء', 'الكهف', 'مريم', 'طه',
  'الأنبياء', 'الحج', 'المؤمنون', 'النور', 'الفرقان', 'الشعراء', 'النمل', 'القصص', 'العنكبوت', 'الروم',
  'لقمان', 'السجدة', 'الأحزاب', 'سبأ', 'فاطر', 'يس', 'الصافات', 'ص', 'الزمر', 'غافر',
  'فصلت', 'الشورى', 'الزخرف', 'الدخان', 'الجاثية', 'الأحقاف', 'محمد', 'الفتح', 'الحجرات', 'ق',
  'الذاريات', 'الطور', 'النجم', 'القمر', 'الرحمن', 'الواقعة', 'الحديد', 'المجادلة', 'الحشر', 'الممتحنة',
  'الصف', 'الجمعة', 'المنافقون', 'التغابن', 'الطلاق', 'التحريم', 'الملك', 'القلم', 'الحاقة', 'المعارج',
  'نوح', 'الجن', 'المزمل', 'المدثر', 'القيامة', 'الإنسان', 'المرسلات', 'النبأ', 'النازعات', 'عبس',
  'التكوير', 'الانفطار', 'المطففين', 'الانشقاق', 'البروج', 'الطارق', 'الأعلى', 'الغاشية', 'الفجر', 'البلد',
  'الشمس', 'الليل', 'الضحى', 'الشرح', 'التين', 'العلق', 'القدر', 'البينة', 'الزلزلة', 'العاديات',
  'القارعة', 'التكاثر', 'العصر', 'الهمزة', 'الفيل', 'قريش', 'الماعون', 'الكوثر', 'الكافرون', 'النصر',
  'المسد', 'الإخلاص', 'الفلق', 'الناس'
];

const SURAH_INDEX = new Map(SURAH_NAMES.map((name, i) => [normalizeArabic(name), i + 1]));
SURAH_INDEX.set(normalizeArabic('الفاتحه'), 1);

/** يحوّل استعلام الآية إلى صيغة «سورة:آية» أو null */
export function parseAyahQuery(raw) {
  const text = normalizeDigits(String(raw ?? '')).trim();
  if (!text) return null;
  const norm = normalizeArabic(text);
  if (norm.includes('ايه الكرسي') || norm.includes('آية الكرسي')) return '2:255';
  const direct = norm.match(/^(\d{1,3})\s*[:：\/]\s*(\d{1,3})$/);
  if (direct) return `${Number(direct[1])}:${Number(direct[2])}`;
  const spaced = norm.match(/^(\d{1,3})\s+(\d{1,3})$/);
  if (spaced) return `${Number(spaced[1])}:${Number(spaced[2])}`;
  const named = norm.match(/^(\S+(?:\s+\S+)?)\s+(\d{1,3})$/);
  if (named) {
    const name = normalizeArabic(named[1]);
    const num = SURAH_INDEX.get(name) || SURAH_INDEX.get(normalizeArabic(named[1].replace(/\s+/g, '')));
    if (num) return `${num}:${Number(named[2])}`;
  }
  return null;
}

/** يحوّل استعلام «YYYY-MM-DD» أو «DD-MM-YYYY» إلى YYYY-MM-DD أو null */
export function normalizeDob(raw) {
  const text = normalizeDigits(String(raw ?? '')).trim();
  let m = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  m = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    const y = Number(m[3]);
    return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return null;
}

/** يرسل صورة من رابطها عبر طابور الإرسال */
export async function sendImageUrl(ctx, url, caption = '') {
  if (!url) return false;
  try {
    if (ctx.outbound?.send) {
      await ctx.outbound.send(
        ctx.jid,
        { image: { url }, caption: truncate(caption, 900) },
        ctx.msg ? { quoted: ctx.msg } : {}
      );
      return true;
    }
    if (typeof ctx.sendImageUrl === 'function') {
      await ctx.sendImageUrl(url, caption);
      return true;
    }
    if (typeof ctx.reply === 'function') {
      await ctx.reply(`${caption ? `${caption}\n` : ''}${url}`);
      return true;
    }
  } catch (err) {
    ctx.logger?.warn?.({ err: err?.message }, 'فشل إرسال صورة من رابط');
    try {
      if (typeof ctx.reply === 'function') {
        await ctx.reply(`ما قدرت أرسل الصورة، هذا الرابط:\n${url}`);
        return false;
      }
    } catch {
      // تجاهل
    }
  }
  return false;
}

function apiFail(ctx, res) {
  return ctx.reply(errFrame(dazaiErrorText(res?.error), 'Dazai API'));
}

/** يشغّل صورة عشوائية من /api/img/random (يستخدمه أمر .صوره بلا اسم أيضًا) */
export async function runRandomImage(ctx, params = {}) {
  if (!hasDazaiKey(ctx?.cfg, ctx?.env || process.env)) {
    return ctx.reply(missingKeyMessage());
  }
  const res = await dazaiGetFor(ctx, '/api/img/random', params);
  if (!res.ok || !res.data?.url) return apiFail(ctx, res);
  await sendImageUrl(ctx, res.data.url, '🖼️ صورة عشوائية');
  return null;
}

/** يشغّل صورة حيوان/أنمي/ميم ويرسلها كصورة */
async function runImageEndpoint(ctx, path, params, caption, fallbackText) {
  if (!hasDazaiKey(ctx?.cfg, ctx?.env || process.env)) {
    return ctx.reply(missingKeyMessage());
  }
  const res = await dazaiGetFor(ctx, path, params);
  if (!res.ok || !res.data?.url) {
    if (fallbackText && res.error?.code !== 'missing_key') {
      return ctx.reply(errFrame(dazaiErrorText(res.error), fallbackText));
    }
    return apiFail(ctx, res);
  }
  const title = typeof caption === 'function' ? caption(res.data) : caption;
  await sendImageUrl(ctx, res.data.url, title);
  return null;
}

const API_BUTTONS = [{ id: 'cmd:menu', text: '📋 القائمة' }];

/** يحلل وسائط أمر العملات: مبلغ/من/إلى */
export function parseCurrencyArgs(raw) {
  const tokens = String(raw ?? '').trim().split(/\s+/).filter(Boolean);
  let amount = 1;
  let hasAmount = false;
  const codes = [];
  for (const token of tokens) {
    const clean = normalizeDigits(token);
    if (/^\d+(?:\.\d+)?$/.test(clean)) {
      amount = Number(clean);
      hasAmount = true;
    } else if (/^[A-Za-z]{3}$/.test(token)) {
      codes.push(token.toUpperCase());
    }
  }
  return {
    amount: hasAmount ? amount : 1,
    from: codes[0] || 'USD',
    to: codes[1] || ''
  };
}

const RATE_CODES = ['YER', 'SAR', 'AED', 'EGP', 'KWD', 'OMR', 'QAR', 'JOD', 'USD', 'EUR', 'GBP', 'TRY'];

export const dazaiApiCommands = [
  {
    id: 'quran',
    name: 'قران',
    aliases: ['قرآن', 'ايه', 'آيه', 'آية', 'ayah', 'quran'],
    category: 'tools',
    description: 'آية قرآنية بالرسم العثماني (سورة:آية مثل 2:255)',
    usage: '.قران 2:255 | .ايه البقرة 255',
    async run(ctx) {
      const query = parseAyahQuery(ctx.rest || ctx.args?.join(' '));
      if (!query) {
        return ctx.reply('اكتب رقم الآية مثل: .قران 2:255 أو .ايه البقرة 255');
      }
      if (!hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        return ctx.reply(missingKeyMessage());
      }
      const res = await dazaiGetFor(ctx, '/api/quran', { ayah: query });
      if (!res.ok || !res.data) return apiFail(ctx, res);
      const d = res.data;
      const surahName = d.surah?.name || '';
      const lines = [
        truncate(String(d.text || ''), 1400),
        DIVIDER,
        `${surahName} — ${d.reference || query}`,
        d.edition?.englishName ? `الرواية: ${d.edition.englishName}` : null
      ].filter(Boolean);
      return ctx.panel('📖 آية قرآنية', lines, { buttons: API_BUTTONS });
    }
  },
  {
    id: 'currency',
    name: 'عملات',
    aliases: ['العملات', 'أسعار_العملات', 'اسعار_العملات', 'currency'],
    category: 'tools',
    description: 'أسعار صرف العملات أو تحويل مبلغ (.عملات 100 USD YER)',
    usage: '.عملات | .عملات USD | .عملات 100 USD YER',
    async run(ctx) {
      if (!hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        return ctx.reply(missingKeyMessage());
      }
      const { amount, from, to } = parseCurrencyArgs(ctx.rest);
      const params = { from };
      if (to) {
        params.to = to;
        params.amount = amount;
      }
      const res = await dazaiGetFor(ctx, '/api/currency', params);
      if (!res.ok || !res.data) return apiFail(ctx, res);
      const d = res.data;
      if (to) {
        return ctx.panel('💱 تحويل عملة', [
          kv('المبلغ', `${d.amount ?? amount} ${d.from || from}`),
          kv('النتيجة', `${d.result} ${d.to || to}`),
          kv('السعر', `1 ${d.from || from} = ${d.rate} ${d.to || to}`)
        ], { buttons: API_BUTTONS });
      }
      const rates = d.rates || {};
      const lines = [];
      for (const code of RATE_CODES) {
        if (code === from) continue;
        if (Number.isFinite(Number(rates[code]))) {
          lines.push(`${code}: ${Number(rates[code]).toLocaleString('en-US', { maximumFractionDigits: 4 })}`);
        }
      }
      if (!lines.length) lines.push('ما فيه أسعار متاحة الآن.');
      return ctx.panel(`💱 أسعار العملات مقابل ${d.base || from}`, lines.slice(0, 10), {
        buttons: API_BUTTONS
      });
    }
  },
  {
    id: 'goldPrice',
    name: 'ذهب',
    aliases: ['الذهب', 'سعر_الذهب', 'أسعار_الذهب', 'اسعار_الذهب', 'xau'],
    category: 'tools',
    description: 'سعر أونصة وجرام الذهب أو الفضة بالدولار',
    usage: '.ذهب | .ذهب فضه',
    async run(ctx) {
      if (!hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        return ctx.reply(missingKeyMessage());
      }
      const word = normalizeArabic(ctx.args?.[0] || ctx.rest || '');
      const symbol = ['فضه', 'فضة', 'silver', 'xag'].includes(word) ? 'XAG' : 'XAU';
      const res = await dazaiGetFor(ctx, '/api/gold', { symbol });
      if (!res.ok || !res.data) return apiFail(ctx, res);
      const d = res.data;
      return ctx.panel(symbol === 'XAU' ? '🥇 سعر الذهب' : '🥈 سعر الفضة', [
        kv('المعدن', symbol === 'XAU' ? 'ذهب' : 'فضة'),
        kv('الأونصة', `${d.pricePerOunce} ${d.currency || 'USD'}`),
        kv('الجرام', `${d.pricePerGram} ${d.currency || 'USD'}`)
      ], { buttons: API_BUTTONS });
    }
  },
  {
    id: 'crypto',
    name: 'كريبتو',
    aliases: ['سهم', 'أسهم', 'اسهم', 'عملات_رقميه', 'عملات_رقمية', 'عملة_رقمية', 'crypto', 'btc'],
    category: 'tools',
    description: 'سعر عملة رقمية بالدولار (.كريبتو btc)',
    usage: '.كريبتو btc | .سهم ethereum',
    async run(ctx) {
      if (!hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        return ctx.reply(missingKeyMessage());
      }
      const coin = String(ctx.args?.[0] || 'bitcoin').toLowerCase();
      const vs = String(ctx.args?.[1] || 'usd').toLowerCase();
      const res = await dazaiGetFor(ctx, '/api/crypto', { coin, vs });
      if (!res.ok || !res.data) return apiFail(ctx, res);
      const d = res.data;
      return ctx.panel('🪙 سعر العملة الرقمية', [
        kv('العملة', d.coin || coin),
        kv('السعر', `${d.price} ${String(d.vs || vs).toUpperCase()}`)
      ], { buttons: API_BUTTONS });
    }
  },
  {
    id: 'news',
    name: 'اخبار',
    aliases: ['أخبار', 'الأخبار', 'news'],
    category: 'tools',
    description: 'آخر الأخبار من Google News حسب الموضوع',
    usage: '.اخبار اليمن',
    async run(ctx) {
      if (!hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        return ctx.reply(missingKeyMessage());
      }
      const q = String(ctx.rest || '').trim() || 'اليمن';
      const res = await dazaiGetFor(ctx, '/api/news', { q, lang: 'ar', limit: 5 });
      if (!res.ok || !res.data) return apiFail(ctx, res);
      const items = Array.isArray(res.data.items) ? res.data.items : [];
      if (!items.length) return ctx.reply(`ما لقيت أخبارًا عن «${truncate(q, 40)}» الآن.`);
      const lines = items.slice(0, 5).map((item) => {
        const src = item.source?.name ? ` — ${item.source.name}` : '';
        return `✦ ${truncate(String(item.title || ''), 100)}${src}`;
      });
      return ctx.panel(`📰 أخبار — ${truncate(q, 40)}`, lines, { buttons: API_BUTTONS });
    }
  },
  {
    id: 'books',
    name: 'كتاب',
    aliases: ['كتب', 'بحث_كتب', 'بحث كتب', 'books', 'book'],
    category: 'tools',
    description: 'بحث عن كتب في Open Library',
    usage: '.كتاب javascript',
    async run(ctx) {
      const q = String(ctx.rest || '').trim();
      if (!q) return ctx.reply('اكتب اسم الكتاب أو الكلمة: .كتاب javascript');
      if (!hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        return ctx.reply(missingKeyMessage());
      }
      const res = await dazaiGetFor(ctx, '/api/books', { q, limit: 5 });
      if (!res.ok || !res.data) return apiFail(ctx, res);
      const items = Array.isArray(res.data.items) ? res.data.items : [];
      if (!items.length) return ctx.reply(`ما لقيت كتبًا لـ «${truncate(q, 50)}».`);
      const lines = items.slice(0, 5).map((b) => {
        const authors = Array.isArray(b.authors) && b.authors.length ? b.authors.join(', ') : 'مؤلف غير معروف';
        const year = b.firstPublishedYear ? ` (${b.firstPublishedYear})` : '';
        return `✦ ${truncate(String(b.title || ''), 80)} — ${truncate(authors, 40)}${year}`;
      });
      return ctx.panel(`📚 كتب — ${truncate(q, 40)}`, lines, { buttons: API_BUTTONS });
    }
  },
  {
    id: 'dict',
    name: 'معنى',
    aliases: ['قاموس', 'معني', 'معنى_كلمه', 'معنى كلمة', 'dictionary', 'dict'],
    category: 'tools',
    description: 'معنى كلمة إنجليزية من القاموس',
    usage: '.معنى hello',
    async run(ctx) {
      const word = String(ctx.args?.[0] || ctx.rest || '').trim();
      if (!word) return ctx.reply('اكتب كلمة إنجليزية: .معنى hello');
      if (!hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        return ctx.reply(missingKeyMessage());
      }
      const lang = /^[a-z]{2}$/i.test(ctx.args?.[1] || '') ? String(ctx.args[1]).toLowerCase() : 'en';
      const res = await dazaiGetFor(ctx, '/api/dict', { word, lang });
      if (!res.ok || !res.data) return apiFail(ctx, res);
      const d = res.data;
      const lines = [];
      if (d.phonetic) lines.push(`🔊 ${d.phonetic}`);
      const meanings = Array.isArray(d.meanings) ? d.meanings.slice(0, 2) : [];
      for (const m of meanings) {
        const defs = Array.isArray(m.definitions) ? m.definitions.slice(0, 1) : [];
        for (const def of defs) {
          lines.push(`✦ ${m.partOfSpeech ? `[${m.partOfSpeech}] ` : ''}${truncate(String(def.definition || ''), 220)}`);
        }
      }
      if (!lines.length) lines.push('ما لقيت تعريفًا لهذه الكلمة.');
      return ctx.panel(`📖 معنى ${d.word || word}`, lines.slice(0, 6), { buttons: API_BUTTONS });
    }
  },
  {
    id: 'randomImage',
    name: 'صوره_عشوائيه',
    aliases: ['صورة_عشوائية', 'صوره عشوائيه', 'صورة عشوائية', 'صور_عشوائيه', 'randomimage', 'random_image'],
    category: 'stickers',
    description: 'صورة عشوائية من Dazai API',
    usage: '.صوره_عشوائيه',
    async run(ctx) {
      return runRandomImage(ctx);
    }
  },
  {
    id: 'cat',
    name: 'قطه',
    aliases: ['قطة', 'قطط', 'cat', 'cats'],
    category: 'stickers',
    description: 'صورة قطة عشوائية',
    usage: '.قطه',
    async run(ctx) {
      // 1.12.1: مصدر nezuko /api/fun/cat-image أولًا (بطلب المالك 29 ديسمبر) — يرجّع الصورة نفسها لا JSON
      const NEZUKO_CAT_API = 'https://api.nezuko-wa.web.id/api/fun/cat-image';
      try {
        if (ctx.outbound?.send) {
          await ctx.outbound.send(
            ctx.jid,
            { image: { url: NEZUKO_CAT_API }, caption: '🐱 قطة' },
            ctx.msg ? { quoted: ctx.msg } : {}
          );
          return null;
        }
      } catch {
        /* نجرب مصدر Dazai API */
      }
      return runImageEndpoint(
        ctx,
        '/api/cat',
        {},
        (d) => `🐱 قطة${d.breeds?.[0]?.name ? ` — ${d.breeds[0].name}` : ''}`,
        'صورة قطة'
      );
    }
  },
  {
    id: 'dog',
    name: 'كلب',
    aliases: ['كلاب', 'dog', 'dogs'],
    category: 'stickers',
    description: 'صورة كلب عشوائية',
    usage: '.كلب',
    async run(ctx) {
      // 1.12.1: مصدر nezuko /api/fun/dog-image أولًا (بطلب المالك 29 ديسمبر) ثم Dazai API
      const NEZUKO_DOG_API = 'https://api.nezuko-wa.web.id/api/fun/dog-image';
      try {
        const fetchImpl = ctx.fetchImpl || fetch;
        const res = await fetchImpl(NEZUKO_DOG_API, { headers: { accept: 'application/json' } });
        if (res?.ok) {
          const data = await res.json();
          if (data && data.success !== false && typeof data.url === 'string' && /^https?:\/\//i.test(data.url)) {
            await sendImageUrl(ctx, data.url, '🐶 كلب');
            return null;
          }
        }
      } catch {
        /* نجرب مصدر Dazai API */
      }
      return runImageEndpoint(
        ctx,
        '/api/dog',
        {},
        (d) => `🐶 كلب${d.breed ? ` — ${d.breed}` : ''}`,
        'صورة كلب'
      );
    }
  },
  {
    id: 'anime',
    name: 'انمي',
    aliases: ['أنمي', 'انيمي', 'anime'],
    category: 'stickers',
    description: 'صورة أنمي عشوائية آمنة',
    usage: '.انمي | .انمي waifu',
    async run(ctx) {
      const types = ['neko', 'waifu', 'husbando', 'kitsune', 'senko'];
      const rawType = String(ctx.args?.[0] || '').toLowerCase();
      const type = types.includes(rawType) ? rawType : 'neko';
      return runImageEndpoint(
        ctx,
        '/api/img/anime',
        { type },
        (d) => `🌸 أنمي${d.artist ? ` — ${d.artist}` : ''}`,
        'صورة أنمي'
      );
    }
  },
  {
    id: 'meme',
    name: 'ميم',
    aliases: ['ميمز', 'ميمات', 'meme', 'memes'],
    category: 'stickers',
    description: 'ميم عشوائي من Reddit',
    usage: '.ميم',
    async run(ctx) {
      const sub = String(ctx.args?.[0] || '').trim();
      const params = sub && /^[A-Za-z0-9_]{2,32}$/.test(sub) ? { subreddit: sub } : {};
      return runImageEndpoint(
        ctx,
        '/api/meme',
        params,
        (d) => `😂 ${truncate(String(d.title || 'ميم'), 90)}`,
        'ميم'
      );
    }
  },
  {
    id: 'qr',
    name: 'كيوار',
    aliases: ['qr', 'كيو_ار', 'كود_qr', 'رمز_qr', 'qr_code'],
    category: 'tools',
    description: 'إنشاء رمز QR لأي نص',
    usage: '.كيوار مرحبا',
    async run(ctx) {
      const text = String(ctx.rest || '').trim();
      if (!text) return ctx.reply('اكتب النص بعد الأمر: .كيوار مرحبا');
      if (!hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        return ctx.reply(missingKeyMessage());
      }
      const res = await dazaiGetFor(ctx, '/api/qr', { text, size: 300 });
      if (!res.ok || !res.data?.url) return apiFail(ctx, res);
      await sendImageUrl(ctx, res.data.url, `🔳 QR: ${truncate(text, 60)}`);
      return null;
    }
  },
  {
    id: 'color',
    name: 'لون',
    aliases: ['اللون', 'لون_عشوائي', 'color', 'colour'],
    category: 'tools',
    description: 'لون عشوائي أو تحويل كود hex إلى RGB/HSL',
    usage: '.لون | .لون 7c5cff',
    async run(ctx) {
      if (!hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        return ctx.reply(missingKeyMessage());
      }
      const raw = String(ctx.args?.[0] || '').trim();
      const hex = /^#?[0-9a-fA-F]{6}$/.test(raw) ? raw.replace(/^#/, '') : '';
      if (raw && !hex) return ctx.reply('اكتب كود لون صحيح مثل: .لون 7c5cff');
      const res = await dazaiGetFor(ctx, '/api/color', hex ? { hex } : {});
      if (!res.ok || !res.data) return apiFail(ctx, res);
      const d = res.data;
      return ctx.panel(`🎨 اللون ${d.hex}`, [
        kv('HEX', d.hex),
        kv('RGB', `${d.rgb?.r ?? '—'}, ${d.rgb?.g ?? '—'}, ${d.rgb?.b ?? '—'}`),
        kv('HSL', `${d.hsl?.h ?? '—'}°, ${d.hsl?.s ?? '—'}%, ${d.hsl?.l ?? '—'}%`),
        kv('النص المناسب', d.textColor || '—')
      ], { buttons: API_BUTTONS });
    }
  },
  {
    id: 'age',
    name: 'عمر',
    aliases: ['العمر', 'حساب_العمر', 'age'],
    category: 'tools',
    description: 'حساب العمر من تاريخ الميلاد (YYYY-MM-DD)',
    usage: '.عمر 2000-05-14',
    async run(ctx) {
      const dob = normalizeDob(ctx.rest || ctx.args?.[0]);
      if (!dob) return ctx.reply('اكتب تاريخ الميلاد بصيغة YYYY-MM-DD مثل: .عمر 2000-05-14');
      if (!hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        return ctx.reply(missingKeyMessage());
      }
      const res = await dazaiGetFor(ctx, '/api/age', { dob });
      if (!res.ok || !res.data) return apiFail(ctx, res);
      const d = res.data;
      return ctx.panel('🎂 حساب العمر', [
        kv('تاريخ الميلاد', d.dob || dob),
        kv('العمر', `${d.years} سنة و${d.months} شهر و${d.days} يوم`),
        kv('إجمالي الأيام', d.totalDays),
        d.bornWeekday ? kv('يوم الميلاد', d.bornWeekday) : null,
        d.daysUntilNextBirthday != null ? kv('للعيد القادم', `${d.daysUntilNextBirthday} يوم`) : null
      ].filter(Boolean), { buttons: API_BUTTONS });
    }
  },
  {
    id: 'ipinfo',
    name: 'ايرباي',
    aliases: ['ايباي', 'آي_بي', 'ip', 'ipinfo', 'معلومات_ip'],
    category: 'tools',
    description: 'معلومات عنوان IP (بلد، مدينة، مزود)',
    usage: '.ايرباي 8.8.8.8',
    async run(ctx) {
      if (!hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        return ctx.reply(missingKeyMessage());
      }
      const ip = String(ctx.rest || ctx.args?.[0] || '').trim();
      const res = await dazaiGetFor(ctx, '/api/ipinfo', ip ? { ip } : {});
      if (!res.ok || !res.data) return apiFail(ctx, res);
      const d = res.data;
      return ctx.panel('🌐 معلومات IP', [
        kv('IP', d.ip || ip || '—'),
        kv('البلد', d.country || '—'),
        kv('المدينة', [d.city, d.region].filter(Boolean).join('، ') || '—'),
        kv('المزود', d.connection?.isp || d.connection?.org || '—'),
        d.timezone?.id ? kv('المنطقة الزمنية', d.timezone.id) : null
      ].filter(Boolean), { buttons: API_BUTTONS });
    }
  },
  {
    id: 'domain',
    name: 'دومين',
    aliases: ['نطاق', 'الدومين', 'النطاق', 'domain', 'whois', 'rdap'],
    category: 'tools',
    description: 'بيانات تسجيل نطاق (WHOIS عبر RDAP)',
    usage: '.دومين example.com',
    async run(ctx) {
      if (!hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        return ctx.reply(missingKeyMessage());
      }
      const raw = String(ctx.args?.[0] || ctx.rest || '').trim();
      let name = raw.replace(/^https?:\/\//i, '').split('/')[0].replace(/^www\./i, '').toLowerCase();
      if (!name) return ctx.reply('اكتب اسم النطاق مثل: .دومين example.com');
      const res = await dazaiGetFor(ctx, '/api/domain', { name });
      if (!res.ok || !res.data) return apiFail(ctx, res);
      const d = res.data;
      const dateOf = (s) => (s ? String(s).slice(0, 10) : '—');
      return ctx.panel(`🌐 بيانات النطاق ${d.domain || name}`, [
        kv('المسجّل', d.registrar || '—'),
        kv('تاريخ التسجيل', dateOf(d.registeredAt)),
        kv('تاريخ الانتهاء', dateOf(d.expiresAt)),
        d.nameservers?.length ? kv('DNS', d.nameservers.slice(0, 3).join(', ')) : null
      ].filter(Boolean), { buttons: API_BUTTONS });
    }
  },
  {
    id: 'hash',
    name: 'هاش',
    aliases: ['هش', 'تجزئه', 'تجزئة', 'hash', 'sha256', 'md5', 'sha1', 'sha512'],
    category: 'tools',
    description: 'حساب هاش نص (sha256 افتراضيًا)',
    usage: '.هاش مرحبا | .هاش md5 مرحبا',
    async run(ctx) {
      if (!hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        return ctx.reply(missingKeyMessage());
      }
      const algos = ['md5', 'sha1', 'sha256', 'sha512'];
      const first = String(ctx.args?.[0] || '').toLowerCase();
      let algo = 'sha256';
      let text = String(ctx.rest || '').trim();
      if (algos.includes(first)) {
        algo = first;
        text = String(ctx.rest || '').replace(/^\S+\s*/, '').trim();
      }
      if (!text) return ctx.reply('اكتب النص بعد الأمر: .هاش مرحبا');
      const res = await dazaiGetFor(ctx, '/api/hash', { text, algo });
      if (!res.ok || !res.data) return apiFail(ctx, res);
      const d = res.data;
      return ctx.panel(`#️⃣ هاش ${d.algo || algo}`, [
        truncate(String(d.hex || ''), 400),
        DIVIDER,
        `base64: ${truncate(String(d.base64 || ''), 200)}`
      ], { buttons: API_BUTTONS });
    }
  },
  {
    id: 'shorten',
    name: 'قصير',
    aliases: ['اختصار', 'اختصر_رابط', 'قصّر', 'shorten', 'short'],
    category: 'tools',
    description: 'اختصار رابط طويل',
    usage: '.قصير https://example.com/very/long/link',
    async run(ctx) {
      const match = String(ctx.rest || '').match(/https?:\/\/\S+/i);
      if (!match) return ctx.reply('اكتب رابطًا يبدأ بـ http:// أو https://');
      if (!hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        return ctx.reply(missingKeyMessage());
      }
      const res = await dazaiGetFor(ctx, '/api/shorten', { url: match[0] });
      if (!res.ok || !res.data) return apiFail(ctx, res);
      const d = res.data;
      return ctx.panel('🔗 اختصار رابط', [
        kv('المختصر', d.shortUrl),
        kv('المزوّد', d.provider || '—'),
        kv('الأصلي', truncate(String(d.original || match[0]), 200))
      ], { buttons: API_BUTTONS });
    }
  }
];
