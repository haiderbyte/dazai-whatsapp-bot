/**
 * ملف: src/lib/tools.js
 * الوظيفة: دوال أدوات مساعدة (نصية، وقت، مورس، اختيار عشوائي) تُستخدم في
 *         أوامر قسم «الأدوات» و«الألعاب» وتُختبر بسهولة.
 */

import { normalizeDigits } from './text.js';

/** يعكس حروف النص (مع الحفاظ على الأسطر) */
export function reverseText(text) {
  return String(text ?? '')
    .split('\n')
    .map((line) => Array.from(line).reverse().join(''))
    .join('\n');
}

/** يحسب عدد الكلمات والأحرف والأسطر في نص */
export function countText(text) {
  const s = String(text ?? '').trim();
  if (!s) return { words: 0, chars: 0, lines: 0 };
  const words = s.split(/\s+/).filter(Boolean).length;
  const lines = s.split('\n').length;
  return { words, chars: s.length, lines };
}

/** يحوّل نصًا إلى حروف كبيرة/صغيرة (للإنجليزية) */
export function changeCase(text, mode = 'upper') {
  const s = String(text ?? '');
  if (mode === 'lower') return s.toLowerCase();
  return s.toUpperCase();
}

/** جدول مورس (حروف لاتينية وأرقام) */
const MORSE = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....',
  I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.',
  Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-',
  Y: '-.--', Z: '--..',
  0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-',
  5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.'
};
const MORSE_REV = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));

/** يشفّر النص اللاتيني/الأرقام إلى مورس، ويرجع خطأ للحروف غير المدعومة */
export function morseEncode(text) {
  const s = String(text ?? '').toUpperCase().trim();
  if (!s) return { ok: false, error: 'اكتب نصًا' };
  const words = [];
  for (const word of s.split(/\s+/)) {
    const codes = [];
    for (const ch of word) {
      if (!MORSE[ch]) return { ok: false, error: `الحرف «${ch}» غير مدعوم في مورس` };
      codes.push(MORSE[ch]);
    }
    words.push(codes.join(' '));
  }
  return { ok: true, value: words.join(' / ') };
}

/** يفك مورس إلى نص */
export function morseDecode(code) {
  const s = String(code ?? '').trim();
  if (!s) return { ok: false, error: 'اكتب شفرة مورس' };
  const words = s.split(/\s*\/\s*|\s{3,}/);
  const out = [];
  for (const word of words) {
    const letters = [];
    for (const codePart of word.trim().split(/\s+/)) {
      if (!codePart) continue;
      if (!MORSE_REV[codePart]) return { ok: false, error: 'شفرة مورس غير صحيحة' };
      letters.push(MORSE_REV[codePart]);
    }
    out.push(letters.join(''));
  }
  return { ok: true, value: out.join(' ') };
}

/** يختار عنصرًا عشوائيًا من مصفوفة (يقبل مولّد عشوائي للتجارب) */
export function pickRandom(list, rng = Math.random) {
  if (!Array.isArray(list) || list.length === 0) return undefined;
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
}

/** رقم صحيح عشوائي بين min و max (شامل الطرفين) */
export function randomInt(min, max, rng = Math.random) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

/** يرجّع خيارات «اقرع» من نص مفصول بفواصل أو أسطر */
export function parseChoices(text) {
  return String(text ?? '')
    .split(/[,\n،]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20);
}

/**
 * يعرض الوقت والتاريخ الميلادي والهجري لمنطقة زمنية.
 * @param {Date} date
 * @param {string} timeZone مثل Asia/Aden
 */
export function formatTimeInfo(date = new Date(), timeZone = 'Asia/Aden') {
  const safeTz = String(timeZone || 'Asia/Aden');
  let gregorian = '';
  let time = '';
  let hijri = '';
  let weekday = '';
  try {
    gregorian = new Intl.DateTimeFormat('ar', {
      timeZone: safeTz,
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    }).format(date);
    weekday = new Intl.DateTimeFormat('ar', { timeZone: safeTz, weekday: 'long' }).format(date);
    time = new Intl.DateTimeFormat('en-GB', {
      timeZone: safeTz,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(date);
  } catch {
    gregorian = date.toISOString().slice(0, 10);
    time = date.toISOString().slice(11, 19);
  }
  try {
    hijri = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', {
      timeZone: safeTz,
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    }).format(date);
  } catch {
    hijri = '';
  }
  return { gregorian, weekday, time, hijri, timeZone: safeTz };
}

/** يحوّل مدة بالمللي ثانية إلى نص عربي مختصر (ساعة/دقيقة/ثانية) */
export function humanDuration(ms) {
  const total = Math.max(0, Math.ceil(Number(ms || 0) / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const parts = [];
  if (days) parts.push(`${days} يوم`);
  if (hours) parts.push(`${hours} ساعة`);
  if (minutes) parts.push(`${minutes} دقيقة`);
  if (!days && !hours && !minutes) parts.push(`${seconds} ثانية`);
  return parts.join(' ');
}

/** يرجع وقت التشغيل كنص مختصر */
export function formatUptime(startedAt, now = Date.now()) {
  return humanDuration(now - Number(startedAt || now));
}

/** يتحقق أن النص رقم هاتف دولي معقول */
export function normalizePhone(input) {
  const digits = normalizeDigits(String(input ?? '')).replace(/\D/g, '');
  if (digits.length < 6 || digits.length > 16) return null;
  return digits;
}
