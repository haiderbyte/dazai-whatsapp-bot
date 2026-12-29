/**
 * ملف: src/plugins/member.js
 * الوظيفة: أوامر أعضاء جديدة (ترفيه وأدوات اجتماعية) بلا صلاحيات إدارية:
 *         حب، توافق، نسبة، رقم، حروف، برج، جدول، عداد، اذكار، نصيحه،
 *         لو_خيروك، كذبه، صحيح، تكرار، مثل، معلومه، عضو، نشاطي، توب،
 *         ستريك، شارات، دعاء، قرار.
 *         نقاط التفاعل والتقدم تُخزَّن في طبقة بيانات الاقتصاد (economy.json)
 *         لكل عضو في كل مجموعة، وتُعرض في «.نشاطي» و«.توب» و«.شارات».
 * إضافة 1.10.23.
 */

import { frame, kv, DIVIDER, errFrame } from '../lib/frames.js';
import { normalizeArabic, normalizeDigits, formatNumber, jidUser } from '../lib/text.js';
import { pickRandom, randomInt } from '../lib/tools.js';
import { sameUser, botIdentifiers, getBotIdentity } from '../lib/permissions.js';
import {
  WOULD_YOU_RATHER,
  LIES,
  PROVERBS,
  FACTS,
  DUAS,
  ADVICES,
  zodiacOf,
  matchPercent,
  randomPoints,
  pickTrueFalse,
  pickWouldYouRather
} from '../data/member.js';
import { setGame } from './fun.js';

/** يضيف نقاط تفاعل لعضو في المجموعة (بلا كسر إن غاب مخزن الاقتصاد) */
function award(ctx, min = 2, max = 6) {
  const n = randomPoints(min, max);
  try {
    if (ctx.economy?.addPoints) ctx.economy.addPoints(ctx.groupId, ctx.sender, n);
  } catch {
    // النقاط تحسينية ولا توقف الأمر
  }
  return n;
}

/** يحسب رقم اليوم بتوقيت المستخدم لمقارنة الستريك (YYYY-MM-DD) */
export function dayStamp(ms, timeZone = 'Asia/Aden') {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'Asia/Aden',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

/** يحوّل YYYY-MM-DD إلى يوم رقمي للمقارنة */
function dayNumber(stamp) {
  const t = Date.parse(`${stamp}T00:00:00Z`);
  return Number.isFinite(t) ? Math.floor(t / 86400000) : NaN;
}

/** يحاول قراءة تاريخ من وسائط: YYYY-MM-DD أو DD-MM-YYYY أو «يوم شهر» */
export function parseDateParts(args = []) {
  const tokens = (args || []).map((a) => normalizeDigits(String(a)).trim()).filter(Boolean);
  if (tokens.length >= 1) {
    const first = tokens[0];
    let m = first.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (m) return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
    m = first.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (m) return { year: Number(m[3]), month: Number(m[2]), day: Number(m[1]) };
  }
  if (tokens.length >= 2) {
    const a = Number(tokens[0].replace(/\D/g, ''));
    const b = Number(tokens[1].replace(/\D/g, ''));
    if (Number.isInteger(a) && Number.isInteger(b)) {
      // «5 12» = يوم 5 شهر 12، ونقلبها تلقائيًا إذا كان أحد الرقمين أكبر من 12
      if (a > 12 && b >= 1 && b <= 12 && a <= 31) return { day: a, month: b, year: null };
      if (b > 12 && a >= 1 && a <= 12 && b <= 31) return { day: b, month: a, year: null };
      return { day: a, month: b, year: null };
    }
  }
  return null;
}

/** يحلل وسائط «حب/توافق»: اسمان أو منشن/رد + اسم */
function parseTwoNames(ctx) {
  const raw = String(ctx.rest || '').trim();
  const mentioned = (ctx.mentions || []).filter(Boolean);
  const quoted = ctx.quotedSender || ctx.quotedParticipant;
  const senderName = ctx.memberName ? ctx.memberName(ctx.sender) : jidUser(ctx.sender);
  let text = raw;
  // لو أشّر على عضو نأخذ اسمه طرفًا أول
  if (mentioned.length) {
    const otherName = ctx.memberName ? ctx.memberName(mentioned[0]) : jidUser(mentioned[0]);
    const restName = raw.replace(/@\S+/g, '').trim();
    return [senderName, restName || otherName];
  }
  if (quoted) {
    const otherName = ctx.memberName ? ctx.memberName(quoted) : jidUser(quoted);
    const restName = raw.replace(/@\S+/g, '').trim();
    return [senderName, restName || otherName];
  }
  // اسمان مفصولان بـ«و» أو «مع» أو فاصلة أو شرطة
  const cleaned = normalizeDigits(text)
    .replace(/\s+(مع|و|vs|VS)\s+/g, '|')
    .replace(/[،,]/g, '|')
    .replace(/\s+-\s+/g, '|')
    .replace(/\s+و(?=\S)/g, '|');
  const parts = cleaned
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length >= 2) return [parts[0], parts.slice(1).join(' ')];
  if (parts.length === 1) return [senderName, parts[0]];
  return null;
}

/** يجمع أسماء أعضاء المجموعة (للترتيب) */
function nameOf(ctx, jid) {
  try {
    const n = ctx.memberName ? ctx.memberName(jid) : '';
    return n || jidUser(jid);
  } catch {
    return jidUser(jid);
  }
}

/** شريط تقدم بسيط من 10 خانات */
export function progressBar(pct) {
  const p = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  const filled = Math.round((p / 100) * 10);
  return '▰'.repeat(filled) + '▱'.repeat(10 - filled);
}

/** شارات العضو من أرقامه المحفوظة */
export function badgesOf(u = {}) {
  const list = [
    { id: 'start', emoji: '🌱', name: 'البداية', need: 1, have: Number(u.played || 0), unit: 'لعبة' },
    { id: 'streak3', emoji: '🔥', name: 'ثلاثة أيام', need: 3, have: Number(u.bestStreak || u.streak || 0), unit: 'أيام' },
    { id: 'streak7', emoji: '⚡', name: 'أسبوع كامل', need: 7, have: Number(u.bestStreak || u.streak || 0), unit: 'أيام' },
    { id: 'points50', emoji: '⭐', name: 'خمسين نقطة', need: 50, have: Number(u.points || 0), unit: 'نقطة' },
    { id: 'points200', emoji: '🌟', name: 'مئتي نقطة', need: 200, have: Number(u.points || 0), unit: 'نقطة' },
    { id: 'wins5', emoji: '🏅', name: 'خمس انتصارات', need: 5, have: Number(u.wins || 0), unit: 'فوز' }
  ];
  return list.map((b) => ({ ...b, earned: b.have >= b.need }));
}

/** خيارات «قرار»: نعم/لا/لاحقًا أو اختيار من المقدَّم */
function decideResult(rest) {
  const options = String(rest || '')
    .split(/[,\n،]|\s+او\s+|\s+أو\s+|\s+or\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (options.length >= 2) return { kind: 'pick', value: pickRandom(options), options };
  const answers = ['نعم 👍', 'لا 👎', 'لاحقًا ⏳', 'جرّب حظك مرة ثانية 🎲'];
  return { kind: 'yesno', value: pickRandom(answers) };
}

/** سطر تكرار بشكل مرح: إطار، مدّ، تفريق حروف، وإيموجي يتغيّر مع كل تكرار */
export function funRepeatLine(text, index = 0) {
  const clean = String(text || '').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  const stretched = words.map((w) => [...w].join('ـ')).join(' ');
  const spaced = [...clean].filter((ch) => ch.trim()).join(' ');
  const styles = [
    (t) => `✦ ${t} ✦`,
    () => `😂 ${stretched} 😂`,
    () => `✨ ${spaced} ✨`,
    (t) => `🤪 ${t} 🤪`,
    () => `💫 ${stretched} 💫`,
    (t) => `⭐ ${t} ⭐`,
    (t) => `🔥 ${t} 🔥`,
    (t) => `😜 ${t} 😜`,
    () => `🎉 ${spaced} 🎉`,
    (t) => `😎 ${t} 😎`
  ];
  const style = styles[Math.abs(Number(index) || 0) % styles.length];
  return style(clean);
}

export const memberCommands = [
  {
    id: 'love',
    name: 'حب',
    aliases: ['نسبة_الحب', 'نسبه_الحب', 'توافق_الحب', 'love'],
    category: 'member',
    description: 'نسبة الحب بين اسمين أو عضوين',
    usage: '.حب أحمد وسارة | .حب @عضو',
    async run(ctx) {
      const pair = parseTwoNames(ctx);
      if (!pair) return ctx.reply(errFrame('اكتب اسمين: .حب أحمد وسارة (أو أشر على عضو)', 'حب'));
      const pct = matchPercent(pair[0], pair[1]);
      const hearts = pct >= 80 ? '💞' : pct >= 50 ? '💗' : pct >= 25 ? '💕' : '🤍';
      const pts = award(ctx, 2, 4);
      return ctx.panel('💘 نسبة الحب', [
        `${pair[0]} ❤️ ${pair[1]}`,
        `النسبة: ${pct}% ${hearts}`,
        `${progressBar(pct)}`,
        DIVIDER,
        `+${pts} نقطة تفاعل`
      ], { buttons: [{ id: 'cmd:love', text: '📋 مرة ثانية' }, { id: 'cmd:menu', text: '📋 الأوامر' }] });
    }
  },
  {
    id: 'compat',
    name: 'توافق',
    aliases: ['توافق_الاسماء', 'نسبة_التوافق', 'match'],
    category: 'member',
    description: 'نسبة التوافق بين اسمين أو عضوين',
    usage: '.توافق أحمد وسارة | .توافق @عضو',
    async run(ctx) {
      const pair = parseTwoNames(ctx);
      if (!pair) return ctx.reply(errFrame('اكتب اسمين: .توافق أحمد وسارة (أو أشر على عضو)', 'توافق'));
      const pct = matchPercent(`compat:${pair[0]}`, `compat:${pair[1]}`);
      const label = pct >= 80 ? 'توافق ممتاز 🤝' : pct >= 50 ? 'توافق جيد 👍' : pct >= 25 ? 'توافق متوسط 🙂' : 'توافق ضعيف 🤔';
      const pts = award(ctx, 2, 4);
      return ctx.panel('🤝 التوافق', [
        `${pair[0]} ↔️ ${pair[1]}`,
        `النسبة: ${pct}%`,
        `${progressBar(pct)}`,
        label,
        DIVIDER,
        `+${pts} نقطة تفاعل`
      ], { buttons: [{ id: 'cmd:compat', text: '📋 مرة ثانية' }, { id: 'cmd:menu', text: '📋 الأوامر' }] });
    }
  },
  {
    id: 'percent',
    name: 'نسبة',
    aliases: ['نسبه_مئويه', 'نسبة_مئوية', 'بالميه', 'percent'],
    category: 'member',
    description: 'حساب نسبة مئوية: كم يساوي 25% من 200',
    usage: '.نسبة 25 200',
    async run(ctx) {
      const nums = (ctx.args || [])
        .map((a) => Number(normalizeDigits(String(a)).replace(/[^\d.]/g, '')))
        .filter((n) => Number.isFinite(n));
      if (nums.length < 2) {
        return ctx.reply(errFrame('الصيغة: .نسبة 25 200 (النسبة ثم الرقم)', 'نسبة'));
      }
      const [p, num] = nums;
      const value = (p * num) / 100;
      return ctx.panel('🧮 نسبة مئوية', [
        `${formatNumber(p)}% من ${formatNumber(num)} = ${formatNumber(Math.round(value * 100) / 100)}`
      ], { buttons: [{ id: 'cmd:calc', text: '📋 حاسبة' }] });
    }
  },
  {
    id: 'randnum',
    name: 'رقم',
    aliases: ['رقم_عشوائي', 'عدد_عشوائي', 'راند', 'randnum'],
    category: 'member',
    description: 'رقم عشوائي بين حدين (افتراضيًا من 1 إلى 100)',
    usage: '.رقم | .رقم 1 50',
    async run(ctx) {
      const nums = (ctx.args || [])
        .map((a) => Number(normalizeDigits(String(a)).replace(/[^\d-]/g, '')))
        .filter((n) => Number.isFinite(n));
      let min = 1;
      let max = 100;
      if (nums.length >= 2) {
        min = Math.trunc(Math.min(nums[0], nums[1]));
        max = Math.trunc(Math.max(nums[0], nums[1]));
      } else if (nums.length === 1) {
        max = Math.max(1, Math.trunc(nums[0]));
      }
      if (max - min > 1_000_000_000) max = min + 1_000_000_000;
      const value = randomInt(min, max);
      return ctx.panel('🔢 رقم عشوائي', [`بين ${formatNumber(min)} و${formatNumber(max)}`, `النتيجة: ${formatNumber(value)}`], {
        buttons: [{ id: 'cmd:randnum', text: '📋 رقم آخر' }]
      });
    }
  },
  {
    id: 'letters',
    name: 'حروف',
    aliases: ['حروف_عشوائيه', 'حروف_عشوائية', 'letters'],
    category: 'member',
    description: 'حروف عربية عشوائية (افتراضيًا 8 حروف)',
    usage: '.حروف | .حروف 12',
    async run(ctx) {
      const alphabet = [...'أبتثجحخدذرزسشصضطظعغفقكلمنهوي'];
      const n = Math.max(1, Math.min(30, Number((ctx.args || [])[0]) || 8));
      let out = '';
      for (let i = 0; i < n; i += 1) out += alphabet[randomInt(0, alphabet.length - 1)];
      return ctx.panel('🔤 حروف عشوائية', [`الحروف: ${out}`, `العدد: ${out.length}`], {
        buttons: [{ id: 'cmd:letters', text: '📋 مرة ثانية' }]
      });
    }
  },
  {
    id: 'zodiac',
    name: 'برج',
    aliases: ['برجي', 'الابراج', 'الأبراج', 'zodiac'],
    category: 'member',
    description: 'برجك من تاريخ الميلاد: .برج 5 12 أو .برج 1998-05-12',
    usage: '.برج 5 12',
    async run(ctx) {
      const parsed = parseDateParts(ctx.args);
      if (!parsed) return ctx.reply(errFrame('اكتب تاريخ ميلادك: .برج 5 12 (يوم شهر) أو .برج 1998-05-12', 'برج'));
      const sign = zodiacOf(parsed.month, parsed.day);
      if (!sign) return ctx.reply(errFrame('التاريخ غير صحيح. مثال: .برج 5 12', 'برج'));
      const pts = award(ctx, 1, 3);
      return ctx.panel('♈ برجك', [
        `تاريخ الميلاد: ${parsed.day}/${parsed.month}${parsed.year ? `/${parsed.year}` : ''}`,
        `البرج: ${sign.emoji} ${sign.name}`,
        DIVIDER,
        `+${pts} نقطة تفاعل`
      ], { buttons: [{ id: 'cmd:zodiac', text: '📋 تاريخ آخر' }] });
    }
  },
  {
    id: 'times',
    name: 'جدول',
    aliases: ['جدول_ضرب', 'ضرب', 'times'],
    category: 'member',
    description: 'جدول ضرب رقم من 1 إلى 12',
    usage: '.جدول 7',
    async run(ctx) {
      const n = Number(normalizeDigits(String((ctx.args || [])[0] || '')).replace(/[^\d]/g, ''));
      if (!Number.isInteger(n) || n < 1 || n > 12) {
        return ctx.reply(errFrame('اكتب رقمًا من 1 إلى 12: .جدول 7', 'جدول'));
      }
      const lines = [];
      for (let i = 1; i <= 12; i += 1) lines.push(`${n} × ${i} = ${n * i}`);
      return ctx.panel(`✖️ جدول ${n}`, lines, { buttons: [{ id: 'cmd:times', text: '📋 جدول آخر' }] });
    }
  },
  {
    id: 'countdown',
    name: 'عداد',
    aliases: ['تنازلي', 'عداد_تنازلي', 'countdown'],
    category: 'member',
    description: 'الوقت المتبقي لتاريخ معيّن: .عداد 2027-01-01',
    usage: '.عداد 2027-01-01',
    async run(ctx) {
      const parsed = parseDateParts(ctx.args);
      if (!parsed) return ctx.reply(errFrame('اكتب التاريخ: .عداد 2027-01-01', 'عداد'));
      const year = parsed.year || new Date(ctx.now()).getFullYear();
      const target = Date.UTC(year, parsed.month - 1, parsed.day, 0, 0, 0);
      if (!Number.isFinite(target)) return ctx.reply(errFrame('تاريخ غير صحيح.', 'عداد'));
      const diff = target - Number(ctx.now());
      if (diff <= 0) return ctx.reply(errFrame('هذا التاريخ مضى. جرّب تاريخًا قادمًا.', 'عداد'));
      const days = Math.floor(diff / 86400000);
      const hours = Math.floor((diff % 86400000) / 3600000);
      return ctx.panel('⏳ عداد', [
        kv('التاريخ', `${parsed.day}/${parsed.month}/${year}`),
        `المتبقي: ${formatNumber(days)} يوم و${formatNumber(hours)} ساعة`
      ], { buttons: [{ id: 'cmd:countdown', text: '📋 تاريخ آخر' }] });
    }
  },
  {
    id: 'adhkar',
    name: 'اذكار',
    aliases: ['ذكر', 'أذكار', 'adhkar', 'dhikr'],
    category: 'member',
    description: 'ذكر/دعاء قصير عشوائي',
    usage: '.اذكار',
    async run(ctx) {
      const pts = award(ctx, 1, 2);
      return ctx.panel('📿 ذكر', [pickRandom(DUAS), DIVIDER, `+${pts} نقطة تفاعل`], {
        buttons: [{ id: 'cmd:adhkar', text: '📋 ذكر آخر' }]
      });
    }
  },
  {
    id: 'advice',
    name: 'نصيحه',
    aliases: ['نصيحة', 'نصايح', 'advice'],
    category: 'member',
    description: 'نصيحة قصيرة عشوائية',
    usage: '.نصيحه',
    async run(ctx) {
      return ctx.panel('💡 نصيحة', [pickRandom(ADVICES)], {
        buttons: [{ id: 'cmd:advice', text: '📋 نصيحة أخرى' }]
      });
    }
  },
  {
    id: 'wyr',
    name: 'لو_خيروك',
    aliases: ['لو خيروك', 'خيروك', 'خيرك', 'wyr'],
    category: 'member',
    description: 'سؤال «لو خيروك» بخيارين (اختر زر أ أو ب)',
    usage: '.لو_خيروك',
    async run(ctx) {
      const q = pickWouldYouRather();
      setGame(ctx, { kind: 'wyr', question: q, optionA: q.a, optionB: q.b });
      return ctx.replyButtons({
        title: '🤔 لو خيروك',
        body: frame('🤔 لو خيروك', [`أ) ${q.a}`, `ب) ${q.b}`, DIVIDER, 'اختر من الأزرار أو اكتب .جواب أ / .جواب ب']),
        footer: ctx.cfg?.botName || 'دزاري',
        buttons: [
          { id: 'ans:a', text: '⚡ أ' },
          { id: 'ans:b', text: '⚡ ب' }
        ]
      });
    }
  },
  {
    id: 'lie',
    name: 'كذبه',
    aliases: ['كذبة', 'كذب', 'lies'],
    category: 'member',
    description: 'كذبة اليوم (مزاح خفيف)',
    usage: '.كذبه',
    async run(ctx) {
      return ctx.panel('😏 كذبة اليوم', [pickRandom(LIES)], {
        buttons: [{ id: 'cmd:lie', text: '📋 كذبة ثانية' }]
      });
    }
  },
  {
    id: 'truefalse',
    name: 'صحيح',
    aliases: ['صح_خطا', 'صح خطا', 'صح_ام_خطا', 'truefalse', 'tf'],
    category: 'member',
    description: 'سؤال صح أم خطأ (أجب بـ .جواب صح أو .جواب خطأ)',
    usage: '.صحيح',
    async run(ctx) {
      const q = pickTrueFalse();
      setGame(ctx, { kind: 'tf', answer: q.answer, question: q.text });
      return ctx.replyButtons({
        title: '✅❌ صح أم خطأ',
        body: frame('✅❌ صح أم خطأ', [q.text, DIVIDER, 'اكتب: .جواب صح أو .جواب خطأ']),
        footer: ctx.cfg?.botName || 'دزاري',
        buttons: [
          { id: 'ans:صح', text: '⚡ صح ✅' },
          { id: 'ans:خطأ', text: '⚡ خطأ ❌' }
        ]
      });
    }
  },
  {
    id: 'repeat',
    name: 'تكرار',
    aliases: ['كرر_لي', 'تكرار_نص', 'echo'],
    category: 'member',
    description: 'تكرار نص بطريقة مضحكة (تنسيق مرح للأعضاء)',
    usage: '.تكرار 3 مرحبا',
    async run(ctx) {
      const first = (ctx.args || [])[0];
      const n = Number(normalizeDigits(String(first || '')).replace(/[^\d]/g, ''));
      const text = (ctx.rest || '').replace(String(first || ''), '').trim();
      if (!Number.isInteger(n) || n < 1 || n > 10 || !text) {
        return ctx.reply(errFrame('الصيغة: .تكرار 3 مرحبا (من 1 إلى 10 مرات)', 'تكرار'));
      }
      const body = Array.from({ length: n }, (_, i) => funRepeatLine(text, i)).join('\n');
      return ctx.panel('🔁 تكرار مرح', [body.slice(0, 900)], {
        buttons: [{ id: 'cmd:repeat', text: '📋 مرة ثانية' }]
      });
    }
  },
  {
    id: 'proverb',
    name: 'مثل',
    aliases: ['امثال', 'أمثال', 'مثل_شعبي', 'proverb'],
    category: 'member',
    description: 'مثل شعبي عشوائي',
    usage: '.مثل',
    async run(ctx) {
      return ctx.panel('📜 مثل', [pickRandom(PROVERBS)], {
        buttons: [{ id: 'cmd:proverb', text: '📋 مثل آخر' }]
      });
    }
  },
  {
    id: 'fact',
    name: 'معلومه',
    aliases: ['معلومة', 'هل_تعلم', 'معرفه', 'fact'],
    category: 'member',
    description: 'معلومة عامة قصيرة',
    usage: '.معلومه',
    async run(ctx) {
      const pts = award(ctx, 1, 3);
      return ctx.panel('📚 معلومة', [pickRandom(FACTS), DIVIDER, `+${pts} نقطة تفاعل`], {
        buttons: [{ id: 'cmd:fact', text: '📋 معلومة أخرى' }]
      });
    }
  },
  {
    id: 'memberpick',
    name: 'عضو',
    aliases: ['عضو_عشوائي', 'عضو عشوائي', 'randommember'],
    category: 'member',
    description: 'اختيار عضو عشوائي من المجموعة',
    usage: '.عضو',
    groupOnly: true,
    async run(ctx) {
      const raw = (ctx.metadata?.participants || [])
        .map((p) => (typeof p === 'string' ? p : p?.id || p?.phoneNumber || p?.lid))
        .filter(Boolean)
        .map(String);
      const botIds = [...botIdentifiers(ctx.sock?.user || {}), ...getBotIdentity(), ctx.botJid || ''].filter(Boolean);
      const pool = [];
      for (const id of raw) {
        const key = ctx.memberKey ? ctx.memberKey(id) || id : id;
        if (botIds.some((b) => sameUser(b, key) || sameUser(b, id))) continue;
        if (!pool.some((x) => sameUser(x, key))) pool.push(key);
      }
      if (!pool.length) return ctx.reply(errFrame('ما لقيت أعضاء في المجموعة.', 'عضو'));
      const chosen = pickRandom(pool);
      const mm = ctx.memberMention ? ctx.memberMention(chosen) : { text: `@${jidUser(chosen)}`, jids: [chosen] };
      return ctx.panel('🎯 عضو عشوائي', [`الاختيار وقع على: ${mm.text}`], {
        mentions: mm.jids,
        buttons: [{ id: 'cmd:memberpick', text: '📋 اختيار آخر' }]
      });
    }
  },
  {
    id: 'mypoints',
    name: 'نشاطي',
    aliases: ['نشاط', 'نقاط_التفاعل', 'تفاعلي', 'mypoints'],
    category: 'member',
    description: 'نقاط التفاعل والستريك والألعاب وتقدمك',
    usage: '.نشاطي',
    async run(ctx) {
      const u = ctx.economy?.getUser ? ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true }) : {};
      const points = Number(u.points || 0);
      const level = 1 + Math.floor(points / 50);
      const inLevel = points % 50;
      const pct = Math.round((inLevel / 50) * 100);
      return ctx.panel('📊 نشاطي', [
        kv('نقاط التفاعل', `${formatNumber(points)} ⭐`),
        kv('المستوى', `${level} — ${progressBar(pct)} ${pct}%`),
        kv('الستريك', `${formatNumber(u.streak || 0)} يوم (الأفضل: ${formatNumber(u.bestStreak || 0)})`),
        kv('الألعاب', `${formatNumber(u.played || 0)} — الانتصارات: ${formatNumber(u.wins || 0)}`),
        DIVIDER,
        'اجمع النقاط من الألعاب والأوامر الترفيهية و«.ستريك» اليومي.'
      ], {
        buttons: [
          { id: 'cmd:pointstop', text: '📋 الترتيب' },
          { id: 'cmd:badges', text: '📋 شاراتي' }
        ]
      });
    }
  },
  {
    id: 'pointstop',
    name: 'توب',
    aliases: ['متصدرين_النشاط', 'توب_التفاعل', 'الاعلي', 'topactivity'],
    category: 'member',
    description: 'ترتيب الأعضاء حسب نقاط التفاعل في المجموعة',
    usage: '.توب',
    groupOnly: true,
    async run(ctx) {
      let list = [];
      try {
        list = ctx.economy?.pointsLeaderboard ? ctx.economy.pointsLeaderboard(ctx.groupId, 10) : [];
      } catch {
        list = [];
      }
      const rows = list.filter((r) => (r.points || 0) > 0);
      if (!rows.length) return ctx.panel('🏆 توب النشاط', ['ما فيه نقاط تفاعل بعد — ابدأ بـ .حظ أو .نشاطي'], {});
      const medals = ['🥇', '🥈', '🥉'];
      const lines = rows.map((r, i) => `${medals[i] || `${i + 1}.`} ${nameOf(ctx, r.jid)} — ${formatNumber(r.points)} نقطة`);
      return ctx.panel('🏆 توب النشاط', lines, {
        buttons: [{ id: 'cmd:mypoints', text: '📋 نشاطي' }]
      });
    }
  },
  {
    id: 'streak',
    name: 'ستريك',
    aliases: ['سلسلة', 'سلسله', 'streak'],
    category: 'member',
    description: 'تسجيل الحضور اليومي وزيادة الستريك ونقاط التفاعل',
    usage: '.ستريك',
    async run(ctx) {
      if (!ctx.economy?.getUser) return ctx.reply(errFrame('مخزن البيانات غير متاح.', 'ستريك'));
      const now = Number(ctx.now());
      const today = dayStamp(now, ctx.cfg?.timezone || 'Asia/Aden');
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const todayNum = dayNumber(today);
      if (u.lastStreak === today || (u.lastStreak && dayNumber(String(u.lastStreak)) === todayNum)) {
        return ctx.panel('🔥 ستريك', [
          `سجّلت اليوم بالفعل — ستريكك ${formatNumber(u.streak || 1)} يوم`,
          'ارجع بكرا عشان تكمّل السلسلة.'
        ], { buttons: [{ id: 'cmd:mypoints', text: '📋 نشاطي' }] });
      }
      const lastNum = u.lastStreak ? dayNumber(String(u.lastStreak)) : NaN;
      const streak = Number.isFinite(lastNum) && todayNum - lastNum === 1 ? (u.streak || 0) + 1 : 1;
      const best = Math.max(streak, Number(u.bestStreak || 0));
      const bonus = 5 + Math.min(streak, 10);
      ctx.economy.setUser(ctx.groupId, ctx.sender, { streak, bestStreak: best, lastStreak: today });
      ctx.economy.addPoints(ctx.groupId, ctx.sender, bonus);
      return ctx.panel('🔥 ستريك', [
        `ستريكك الآن: ${formatNumber(streak)} يوم`,
        `أفضل ستريك: ${formatNumber(best)} يوم`,
        DIVIDER,
        `+${bonus} نقطة تفاعل ⭐`
      ], { buttons: [{ id: 'cmd:mypoints', text: '📋 نشاطي' }] });
    }
  },
  {
    id: 'badges',
    name: 'شارات',
    aliases: ['شاراتي', 'شاره', 'badges'],
    category: 'member',
    description: 'شاراتك وإنجازاتك من نقاط التفاعل والستريك',
    usage: '.شارات',
    async run(ctx) {
      const u = ctx.economy?.getUser ? ctx.economy.getUser(ctx.groupId, ctx.sender) : {};
      const list = badgesOf(u);
      const lines = list.map((b) =>
        b.earned
          ? `${b.emoji} ${b.name} ✅`
          : `${b.emoji} ${b.name} — ${formatNumber(b.have)}/${formatNumber(b.need)} ${b.unit}`
      );
      const earned = list.filter((b) => b.earned).length;
      return ctx.panel(`🎖️ شاراتي (${earned}/${list.length})`, lines, {
        buttons: [{ id: 'cmd:mypoints', text: '📋 نشاطي' }]
      });
    }
  },
  {
    id: 'dua',
    name: 'دعاء',
    aliases: ['ادعيه', 'أدعية', 'دعاء_اليوم', 'dua'],
    category: 'member',
    description: 'دعاء قصير عشوائي',
    usage: '.دعاء',
    async run(ctx) {
      return ctx.panel('🤲 دعاء', [pickRandom(DUAS)], {
        buttons: [{ id: 'cmd:dua', text: '📋 دعاء آخر' }]
      });
    }
  },
  {
    id: 'decide',
    name: 'قرار',
    aliases: ['نعم_ام_لا', 'قرار_سريع', 'yesno'],
    category: 'member',
    description: 'قرار عشوائي: نعم/لا، أو اختر بين خيارين',
    usage: '.قرار | .قرار شاي أو قهوة',
    async run(ctx) {
      const res = decideResult(ctx.rest);
      if (res.kind === 'pick') {
        return ctx.panel('🎯 قرار', [`الخيارات: ${res.options.join(' • ')}`, `القرار: ${res.value}`], {
          buttons: [{ id: 'cmd:decide', text: '📋 قرار آخر' }]
        });
      }
      return ctx.panel('🎯 قرار', [`القرار: ${res.value}`], {
        buttons: [{ id: 'cmd:decide', text: '📋 قرار آخر' }]
      });
    }
  }
];
