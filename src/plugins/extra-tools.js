/**
 * ملف: src/plugins/extra-tools.js
 * الوظيفة: أدوات إضافية لقسم الأدوات (tools) — 1.12.0:
 *   - .غائب <سبب> و .راجع: وضع الغياب (رد تلقائي لمن يذكر الغائب/يرد على رسالته).
 *   - .بومودورو [دقائق]: مؤقت تركيز مع تنبيه عند الانتهاء.
 *   - .وحدات <قيمة> <من> <إلى>: تحويل وحدات (طول/وزن/حرارة/حجم/بيانات/وقت).
 *   - .مرادف <كلمة>: مرادفات عربية (قاموس محلي ثم الذكاء الاصطناعي احتياطًا).
 *   - .كلمات <اسم الأغنية>: كلمات الأغنية من LRCLIB (بلا مفاتيح).
 *   - .تابع_قناه <رابط قناة واتساب>: متابعة قناة واتساب عبر البوت.
 */

import { frame, DIVIDER, kv, errFrame } from '../lib/frames.js';
import { normalizeArabic, normalizeDigits, truncate } from '../lib/text.js';

const statusText = (on) => (on ? '✅ مفعّل' : '❌ متوقف');

/** قاموس مرادفات عربية شائع (مفتاح مُطبَّع بـ normalizeArabic) */
export const SYNONYMS = {
  سعيد: ['فرحان', 'مسرور', 'مبتهج', 'مسرور'],
  حزين: ['كئيب', 'مهموم', 'مغموم', 'محزون'],
  كبير: ['ضخم', 'عظيم', 'واسع', 'جسيم'],
  صغير: ['ضئيل', 'قليل', 'صغير الحجم', 'حقير'],
  سريع: ['عاجل', 'خاطف', 'وشيك', 'متسارع'],
  بطيء: ['متمهل', 'ثقيل', 'متأنٍ'],
  جميل: ['حسن', 'بديع', 'أنيق', 'رائع'],
  قبيح: ['دميم', 'شنيع', 'بشع'],
  قوي: ['متين', 'صلب', 'شديد', 'راسخ'],
  ضعيف: ['واهن', 'هزيل', 'رخو'],
  ذكي: ['فطن', 'نبيه', 'لماح', 'حاذق'],
  غبي: ['أحمق', 'جاهل', 'بليد'],
  غني: ['ثري', 'موسر', 'مقتدر'],
  فقير: ['معوز', 'معدم', 'محتاج'],
  شجاع: ['جسور', 'مقدام', 'باسل'],
  جبان: ['خائف', 'هياب', 'خور'],
  صادق: ['صريح', 'صدوق', 'أمين'],
  كاذب: ['دجال', 'مخادع', 'كذوب'],
  قديم: ['عتيق', 'عريق', 'أثري'],
  جديد: ['حديث', 'طازج', 'مستحدث'],
  نظيف: ['نقي', 'طاهر', 'نظيف'],
  وسخ: ['قذر', 'متسخ', 'دنس'],
  صعب: ['عسير', 'شاق', 'معقد'],
  سهل: ['يسير', 'ميسور', 'بسيط'],
  كثير: ['وفير', 'غزير', 'جم'],
  قليل: ['نادر', 'يسير', 'شحيح'],
  يحب: ['يهوى', 'يعشق', 'يود'],
  يكره: ['يمقت', 'يبغض', 'ينفر'],
  يذهب: ['يرحل', 'ينطلق', 'يمضي'],
  ياتي: ['يجيء', 'يحضر', 'يقدم'],
  يساعد: ['يعاون', 'ينصر', 'يؤازر'],
  يفهم: ['يدرك', 'يعي', 'يستوعب'],
  يفكر: ['يتدبر', 'يتأمل', 'يمعن'],
  يتكلم: ['يتحدث', 'ينطق', 'يتكلم'],
  يضحك: ['يقهقه', 'يبتسم', 'يهلل'],
  يبكي: ['ينتحب', 'يحزن', 'يذرف'],
  ياكل: ['يتناول', 'يلتهم', 'يطعم'],
  ينام: ['يرقد', 'يهجع', 'ينعس'],
  يستيقظ: ['يصحو', 'ينتبه', 'يستفيق'],
  يعمل: ['يكد', 'يجتهد', 'يشتغل'],
  يدرس: ['يتعلم', 'يذاكر', 'يطالع'],
  يلعب: ['يمرح', 'يتسلى', 'لهو'],
  يقرا: ['يطالع', 'يتصفح', 'يقرأ'],
  يكتب: ['يسطر', 'يدون', 'يحرر'],
  بيت: ['منزل', 'دار', 'مسكن'],
  طريق: ['سبيل', 'مسار', 'درب'],
  سيارة: ['مركبة', 'عربة', 'سيارة'],
  صديق: ['رفيق', 'زميل', 'خليل'],
  عدو: ['خصم', 'منافس', 'ضد'],
  عمل: ['وظيفة', 'مهنة', 'شغل'],
  مال: ['نقود', 'ثروة', 'دراهم'],
  وقت: ['زمن', 'حين', 'أوان'],
  يوم: ['نهار', 'يوما'],
  ليل: ['ليل', 'ظلام', 'مساء'],
  ماء: ['مياه', 'شراب'],
  نار: ['لهب', 'جحيم', 'حريق'],
  سماء: ['سحاب', 'جو', 'فضاء'],
  ارض: ['يابسة', 'تراب', 'أرض'],
  شمس: ['نجم', 'ضياء', 'نهار'],
  قمر: ['بدر', 'هلال', 'نجم'],
  مطر: ['غيث', 'وابل', 'ديمة'],
  ريح: ['نسيم', 'عاصفة', 'هواء'],
  جبل: ['مرتفع', 'قمة', 'تل'],
  بحر: ['يم', 'محيط', 'خضم'],
  سلام: ['أمان', 'هدوء', 'سلم'],
  حرب: ['قتال', 'معركة', 'صراع'],
  خوف: ['رهبة', 'خشية', 'وجل'],
  امل: ['رجاء', 'تفاؤل', 'أمنية'],
  حب: ['عشق', 'هوى', 'وداد'],
  كره: ['بغض', 'مقت', 'نفور'],
  فرح: ['سرور', 'بهجة', 'غبطة'],
  حزن: ['أسى', 'كآبة', 'لوعة']
};

/** يرجع مرادفات كلمة من القاموس المحلي */
export function localSynonyms(word) {
  const key = normalizeArabic(String(word || '').trim());
  if (!key) return null;
  if (SYNONYMS[key]) return [...new Set(SYNONYMS[key])];
  // لو الكلمة غير مضبوطة بعلامة (ال): جرّب حذفها
  if (key.startsWith('ال')) {
    const bare = key.slice(2);
    if (SYNONYMS[bare]) return [...new Set(SYNONYMS[bare])];
  }
  return null;
}

/* ------------------------- تحويل الوحدات ------------------------- */

const UNIT_GROUPS = {
  length: {
    base: 'm',
    units: {
      m: { f: 1, ar: 'متر' },
      km: { f: 1000, ar: 'كيلومتر' },
      cm: { f: 0.01, ar: 'سنتيمتر' },
      mm: { f: 0.001, ar: 'مليمتر' },
      mi: { f: 1609.344, ar: 'ميل' },
      ft: { f: 0.3048, ar: 'قدم' },
      in: { f: 0.0254, ar: 'إنش' },
      yd: { f: 0.9144, ar: 'ياردة' }
    }
  },
  mass: {
    base: 'kg',
    units: {
      kg: { f: 1, ar: 'كيلوغرام' },
      g: { f: 0.001, ar: 'غرام' },
      mg: { f: 0.000001, ar: 'مليغرام' },
      lb: { f: 0.45359237, ar: 'باوند' },
      oz: { f: 0.0283495231, ar: 'أونصة' },
      t: { f: 1000, ar: 'طن' }
    }
  },
  volume: {
    base: 'l',
    units: {
      l: { f: 1, ar: 'لتر' },
      ml: { f: 0.001, ar: 'ملليلتر' },
      gal: { f: 3.785411784, ar: 'غالون' }
    }
  },
  data: {
    base: 'mb',
    units: {
      kb: { f: 1 / 1024, ar: 'كيلوبايت' },
      mb: { f: 1, ar: 'ميجابايت' },
      gb: { f: 1024, ar: 'جيجابايت' },
      tb: { f: 1024 * 1024, ar: 'تيرابايت' }
    }
  },
  time: {
    base: 's',
    units: {
      s: { f: 1, ar: 'ثانية' },
      min: { f: 60, ar: 'دقيقة' },
      h: { f: 3600, ar: 'ساعة' },
      d: { f: 86400, ar: 'يوم' }
    }
  }
};

/** اختصارات الوحدات العربية والإنجليزية → الرمز الداخلي */
const UNIT_ALIASES = {
  // طول
  متر: 'm', امتار: 'm', m: 'm',
  كم: 'km', كيلومتر: 'km', كيلو: 'km', km: 'km',
  سم: 'cm', سنتيمتر: 'cm', cm: 'cm',
  مم: 'mm', مليمتر: 'mm', mm: 'mm',
  ميل: 'mi', اميال: 'mi', mi: 'mi',
  قدم: 'ft', اقدام: 'ft', ft: 'ft',
  انش: 'in', بوصه: 'in', in: 'in',
  يارده: 'yd', yd: 'yd',
  // وزن
  كجم: 'kg', كيلوغرام: 'kg', كيلوجرام: 'kg', kg: 'kg',
  غرام: 'g', جرام: 'g', جم: 'g', g: 'g',
  مليغرام: 'mg', mg: 'mg',
  باوند: 'lb', رطل: 'lb', ارطال: 'lb', lb: 'lb', lbs: 'lb',
  اونصه: 'oz', اونصة: 'oz', oz: 'oz',
  طن: 't', اطنان: 't', t: 't',
  // حجم
  لتر: 'l', l: 'l',
  مل: 'ml', ملليلتر: 'ml', ml: 'ml',
  جالون: 'gal', gal: 'gal',
  // بيانات
  كيلوبايت: 'kb', kb: 'kb',
  ميجا: 'mb', ميجابايت: 'mb', mb: 'mb',
  جيجا: 'gb', جيجابايت: 'gb', gb: 'gb',
  تيرا: 'tb', تيرابايت: 'tb', tb: 'tb',
  // وقت
  ثانيه: 's', ثواني: 's', s: 's', sec: 's',
  دقيقه: 'min', دقائق: 'min', min: 'min',
  ساعه: 'h', ساعات: 'h', h: 'h',
  يوم: 'd', ايام: 'd', d: 'd'
};

const TEMP_ALIASES = {
  س: 'c', م: 'c', مئوي: 'c', مئويه: 'c', سيليزيه: 'c', celsius: 'c', c: 'c',
  ف: 'f', فهرنهايت: 'f', fahrenheit: 'f', f: 'f',
  كلفن: 'k', k: 'k', kelvin: 'k'
};

/** يحلل رمز وحدة ويرجع {dim, unit} أو null */
export function resolveUnit(token) {
  const raw = String(token || '').trim();
  if (!raw) return null;
  const ascii = raw.toLowerCase().replace(/[°\s]/g, '');
  const norm = normalizeArabic(ascii).replace(/\s+/g, '');
  if (TEMP_ALIASES[ascii]) return { dim: 'temp', unit: TEMP_ALIASES[ascii] };
  if (TEMP_ALIASES[norm]) return { dim: 'temp', unit: TEMP_ALIASES[norm] };
  const code = UNIT_ALIASES[norm] || UNIT_ALIASES[ascii];
  if (!code) return null;
  for (const [dim, group] of Object.entries(UNIT_GROUPS)) {
    if (group.units[code]) return { dim, unit: code };
  }
  return null;
}

function toCelsius(v, unit) {
  if (unit === 'f') return ((v - 32) * 5) / 9;
  if (unit === 'k') return v - 273.15;
  return v;
}
function fromCelsius(v, unit) {
  if (unit === 'f') return (v * 9) / 5 + 32;
  if (unit === 'k') return v + 273.15;
  return v;
}

/**
 * يحوّل قيمة بين وحدتين. يرجع { ok, value, from, to, dim } أو { ok:false, error }.
 * الوسائط تقبل أسماء عربية أو إنجليزية (كجم، باوند، م، كم...).
 */
export function convertUnits(value, fromToken, toToken) {
  const num = Number(normalizeDigits(String(value ?? '')).replace(/,/g, ''));
  if (!Number.isFinite(num)) return { ok: false, error: 'القيمة لازم تكون رقمًا' };
  const from = resolveUnit(fromToken);
  const to = resolveUnit(toToken);
  if (!from) return { ok: false, error: `وحدة غير معروفة: ${fromToken}` };
  if (!to) return { ok: false, error: `وحدة غير معروفة: ${toToken}` };
  if (from.dim !== to.dim) return { ok: false, error: 'الوحدتان من نوعين مختلفين' };
  let out;
  if (from.dim === 'temp') {
    out = fromCelsius(toCelsius(num, from.unit), to.unit);
  } else {
    const group = UNIT_GROUPS[from.dim];
    out = (num * group.units[from.unit].f) / group.units[to.unit].f;
  }
  const rounded = Math.round(out * 10000) / 10000;
  const unitLabel = (u) =>
    u.dim === 'temp'
      ? { c: '°C', f: '°F', k: 'K' }[u.unit]
      : (UNIT_GROUPS[u.dim].units[u.unit]?.ar || u.unit);
  return {
    ok: true,
    value: rounded,
    dim: from.dim,
    fromLabel: unitLabel(from),
    toLabel: unitLabel(to)
  };
}

/* ------------------------- كلمات الأغاني ------------------------- */

const LYRICS_API = 'https://lrclib.net/api/search';

/** يجلب كلمات أغنية من LRCLIB (بلا مفاتيح) */
export async function fetchLyrics(query, { fetchImpl = fetch, timeoutMs = 12000 } = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, error: 'اكتب اسم الأغنية (ويفضّل مع الفنان)' };
  let res;
  try {
    const url = `${LYRICS_API}?q=${encodeURIComponent(q)}`;
    res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        'user-agent': 'DazaiWhatsAppBot/1.12 (https://github.com/haiderbyte/dazai-whatsapp-bot)'
      },
      signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined
    });
  } catch (err) {
    const name = err?.name || '';
    if (name === 'TimeoutError' || name === 'AbortError') return { ok: false, error: 'خدمة الكلمات تأخرت، جرّب بعد شوي' };
    return { ok: false, error: 'تعذّر الاتصال بخدمة الكلمات' };
  }
  if (!res.ok) return { ok: false, error: `خدمة الكلمات ردت بخطأ (${res.status})` };
  let list;
  try {
    list = await res.json();
  } catch {
    return { ok: false, error: 'رد غير مفهوم من خدمة الكلمات' };
  }
  if (!Array.isArray(list)) return { ok: false, error: 'ما لقيت كلمات لهذه الأغنية' };
  const hit = list.find((x) => x && typeof x.plainLyrics === 'string' && x.plainLyrics.trim());
  if (!hit) return { ok: false, error: 'ما لقيت كلمات لهذه الأغنية' };
  return {
    ok: true,
    title: hit.trackName || hit.name || q,
    artist: hit.artistName || '',
    lyrics: String(hit.plainLyrics).trim().slice(0, 2500),
    source: 'LRCLIB'
  };
}

/* ------------------------- أوامر الأدوات ------------------------- */

export const extraToolCommands = [
  {
    id: 'absent',
    name: 'غائب',
    aliases: ['غياب', 'وضع_الغياب', 'مشغول', 'absent'],
    category: 'tools',
    description: 'يخليك غائب: البوت يرد على من يذكرك أو يرد على رسالتك بسبب غيابك حتى تكتب .راجع',
    usage: '.غائب مسافر | .غائب بدون سبب = مشغول',
    async run(ctx) {
      const store = ctx.extra;
      if (!store?.setAbsent) return ctx.reply(errFrame('مخزن الغياب غير متاح.', 'غائب'));
      const reason = String(ctx.rest || '').trim() || 'مشغول';
      store.setAbsent(ctx.sender, reason);
      return ctx.panel('🌙 وضع الغياب', [
        kv('الحالة', '✅ غائب'),
        kv('السبب', truncate(reason, 160)),
        DIVIDER,
        'أي أحد يذكرك أو يرد على رسالتك في المجموعة بيوصله رد تلقائي.',
        `لما ترجع اكتب: ${ctx.cfg.prefixes[0]}راجع`
      ], {
        buttons: [{ id: 'cmd:back', text: '📋 رجعت' }]
      });
    }
  },
  {
    id: 'back',
    name: 'راجع',
    aliases: ['رجعت', 'عدت', 'الغاء_الغياب', 'back'],
    category: 'tools',
    description: 'يلغي وضع الغياب (أنا رجعت)',
    usage: '.راجع',
    async run(ctx) {
      const store = ctx.extra;
      if (!store?.clearAbsent) return ctx.reply(errFrame('مخزن الغياب غير متاح.', 'راجع'));
      const was = store.clearAbsent(ctx.sender);
      return ctx.panel('↩️ رجوع', [
        was ? '✅ تم إلغاء وضع الغياب، أهلاً برجعتك.' : 'ما كنت في وضع غياب أصلًا.'
      ]);
    }
  },
  {
    id: 'pomodoro',
    name: 'بومودورو',
    aliases: ['مؤقت_تركيز', 'بومو', 'pomodoro'],
    category: 'tools',
    description: 'مؤقت تركيز: بعد المدة المحددة يرسل لك تنبيه انتهاء الوقت',
    usage: '.بومودورو 25 (الافتراضي 25 دقيقة، من 1 إلى 180)',
    async run(ctx) {
      const raw = normalizeDigits(String(ctx.args?.[0] || '')).replace(/\D/g, '');
      const minutes = Math.min(180, Math.max(1, Number(raw) || 25));
      const ms = minutes * 60 * 1000;
      const runtime = ctx.runtime;
      if (runtime) {
        if (!(runtime.pomodoro instanceof Map)) runtime.pomodoro = new Map();
        const key = `${ctx.jid}:${ctx.sender}`;
        const prev = runtime.pomodoro.get(key);
        if (prev) clearTimeout(prev);
        const timer = setTimeout(() => {
          runtime.pomodoro?.delete?.(key);
          try {
            ctx.outbound?.sendText?.(
              ctx.jid,
              frame('🍅 بومودورو', [`انتهى وقت التركيز (${minutes} دقيقة) ✅`, 'خذ استراحة قصيرة وارجع بقوة 💪']),
              { mentions: [ctx.sender] }
            );
          } catch {
            // التنبيه تحسيني
          }
        }, ms);
        timer.unref?.();
        runtime.pomodoro.set(key, timer);
      }
      return ctx.panel('🍅 بومودورو', [
        kv('المدة', `${minutes} دقيقة`),
        `سأنبّهك هنا عند الانتهاء إن شاء الله.`,
        'اكتب .بومودورو مرة ثانية لتغيير المؤقت'
      ]);
    }
  },
  {
    id: 'units',
    name: 'وحدات',
    aliases: ['تحويل_وحدات', 'وحدات', 'convert', 'unit'],
    category: 'tools',
    description: 'تحويل وحدات: طول/وزن/حرارة/حجم/بيانات/وقت (10 كجم باوند)',
    usage: '.وحدات 10 كجم باوند | .وحدات 100 ف م | .وحدات 5 كم ميل',
    async run(ctx) {
      const raw = normalizeDigits(String(ctx.rest || '')).trim();
      if (!raw) {
        return ctx.panel('📐 تحويل وحدات', [
          'الصيغة: .وحدات <قيمة> <من> <إلى>',
          'مثال: .وحدات 10 كجم باوند',
          'مثال: .وحدات 100 ف م (حرارة)',
          'مثال: .وحدات 5 كم ميل',
          DIVIDER,
          'مدعوم: طول، وزن، حرارة، حجم، بيانات، وقت'
        ]);
      }
      const m = raw.match(/^\s*(-?\d+(?:\.\d+)?)\s+(\S+)\s+(\S+)\s*$/);
      if (!m) return ctx.reply(`الصيغة: .وحدات <قيمة> <من> <إلى> — مثال: .وحدات 10 كجم باوند`);
      const res = convertUnits(m[1], m[2], m[3]);
      if (!res.ok) return ctx.reply(errFrame(res.error, 'وحدات'));
      return ctx.panel('📐 تحويل وحدات', [
        kv('القيمة', `${m[1]} ${res.fromLabel}`),
        kv('النتيجة', `${res.value} ${res.toLabel}`)
      ], {
        buttons: [{ id: 'cmd:units', text: '📋 تحويل آخر' }]
      });
    }
  },
  {
    id: 'synonym',
    name: 'مرادف',
    aliases: ['مرادفات', 'كلمة_مرادفه', 'synonym'],
    category: 'tools',
    description: 'مرادفات كلمة عربية (قاموس محلي ثم الذكاء الاصطناعي احتياطًا)',
    usage: '.مرادف سعيد',
    async run(ctx) {
      const word = String(ctx.rest || '').trim();
      if (!word) return ctx.reply('اكتب الكلمة بعد الأمر، مثال: .مرادف سعيد');
      if (word.length > 40) return ctx.reply('الكلمة طويلة جدًا.');
      const local = localSynonyms(word);
      if (local?.length) {
        return ctx.panel('📖 مرادف', [kv('الكلمة', word), kv('المرادفات', local.join('، '))]);
      }
      // احتياطي: الذكاء الاصطناعي إن كان مفعّلًا
      if (ctx.ai?.enabled) {
        try {
          const out = await ctx.ai.chat([
            { role: 'system', content: 'أعطني مرادفات الكلمة التالية بالعربية كقائمة قصيرة مفصولة بفواصل بلا شرح. إن لم تكن كلمة عربية صحيحة قل: غير معروفة.' },
            { role: 'user', content: word }
          ], {});
          return ctx.panel('📖 مرادف', [kv('الكلمة', word), kv('المرادفات', truncate(out, 500))]);
        } catch {
          // نرجع لرسالة واضحة
        }
      }
      return ctx.reply('ما لقيت مرادفات لهذي الكلمة في القاموس المحلي، جرّب كلمة شائعة أو فعّل الذكاء.');
    }
  },
  {
    id: 'lyrics',
    name: 'كلمات',
    aliases: ['كلمات_الاغنيه', 'كلمات_اغنيه', 'كلمات_الأغنية', 'lyrics'],
    category: 'tools',
    description: 'كلمات أغنية من LRCLIB بلا مفاتيح',
    usage: '.كلمات اسم الأغنية - الفنان',
    async run(ctx) {
      const query = String(ctx.rest || '').trim();
      if (!query) return ctx.reply('اكتب اسم الأغنية، ويفضّل مع الفنان: .كلمات اسم الأغنية - الفنان');
      await ctx.outbound?.typing?.(ctx.jid);
      const res = await fetchLyrics(query, { fetchImpl: ctx.fetchImpl || fetch });
      if (!res.ok) return ctx.reply(errFrame(res.error, 'كلمات'));
      const head = [res.artist ? `${res.title} — ${res.artist}` : res.title, DIVIDER].join('\n');
      const body = truncate(`${head}\n${res.lyrics}`, Math.max(1200, (ctx.cfg?.limits?.maxMessageLength || 3500) - 50));
      return ctx.reply(frame(`🎤 ${truncate(res.title, 60)}`, [body], { footer: `المصدر: ${res.source}` }));
    }
  },
  {
    id: 'followChannel',
    name: 'تابع_قناه',
    aliases: ['متابعه_قناه', 'متابعة_قناة', 'تابع_قناة', 'تابع قناه', 'followchannel'],
    category: 'tools',
    description: 'متابعة قناة واتساب برابطها من حساب البوت',
    usage: '.تابع_قناه https://whatsapp.com/channel/xxxx',
    async run(ctx) {
      const raw = String(ctx.rest || '').trim();
      if (!raw) return ctx.reply('أرسل رابط القناة، مثال: .تابع_قناه https://whatsapp.com/channel/xxxx');
      const m = raw.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]+)/i);
      const id = m ? m[1] : raw.replace(/^@/, '').trim();
      if (!id || !/^[A-Za-z0-9_-]{6,}$/.test(id)) {
        return ctx.reply('رابط القناة غير صحيح. المطلوب: https://whatsapp.com/channel/<المعرّف>');
      }
      const jid = `${id}@newsletter`;
      if (typeof ctx.sock?.newsletterFollow !== 'function') {
        return ctx.reply(errFrame('البوت ما يقدر يتابع القنوات في هذه النسخة من المكتبة.', 'تابع قناة'));
      }
      try {
        await ctx.sock.newsletterFollow(jid);
        return ctx.panel('📡 متابعة قناة', ['✅ تمت متابعة القناة من حساب البوت.']);
      } catch {
        return ctx.reply('تعذّرت متابعة القناة (تأكد من الرابط أو جرّب بعد شوي).');
      }
    }
  }
];

export { statusText };
