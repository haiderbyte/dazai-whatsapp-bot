const DIACRITICS = /[\u064B-\u065F\u0670\u0640]/g;
const ARABIC_INDIC = /[\u0660-\u0669\u06F0-\u06F9]/g;

/** يحوّل الأرقام العربية إلى لاتينية */
export function normalizeDigits(s) {
  return String(s).replace(ARABIC_INDIC, (ch) => {
    const code = ch.charCodeAt(0);
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
    return ch;
  });
}

/**
 * تطبيع بسيط للعربية لمقارنة الأوامر:
 * حذف التشكيل والتطويل، توحيد الألف/الياء/الهاء، أرقام لاتينية، حروف صغيرة.
 */
export function normalizeArabic(input) {
  let s = String(input ?? '');
  s = normalizeDigits(s);
  s = s.replace(DIACRITICS, '');
  s = s.replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي');
  // توحيد المسافات والشرطات السفلية: «منع_الروابط» = «منع الروابط»
  s = s.replace(/_/g, ' ');
  s = s.replace(/\s+/g, ' ').toLowerCase().trim();
  return s;
}

/**
 * يحلل رسالة: هل تبدأ ببادئة أمر؟ ثم يفصل اسم الأمر والوسائط والنص الباقي.
 * لا ينفذ شيء؛ مجرد تحليل نصي آمن.
 */
export function parseCommand(text, prefixes = ['.', '!', '/']) {
  const raw = String(text ?? '').trim();
  if (!raw) return { isCommand: false };
  const prefix = prefixes.find((p) => p && raw.startsWith(p));
  if (!prefix) return { isCommand: false };

  const afterPrefix = raw.slice(prefix.length).trim();
  if (!afterPrefix) return { isCommand: false };

  // أول كلمة هي اسم الأمر (حتى أول مسافة أو سطر جديد)
  const m = afterPrefix.match(/^(\S+)(?:\s+([\s\S]*))?$/);
  const rawName = m ? m[1] : afterPrefix;
  const rest = m && m[2] ? m[2].trim() : '';
  const args = rest ? rest.split(/\s+/).filter(Boolean).slice(0, 20) : [];
  return {
    isCommand: true,
    prefix,
    rawName,
    name: normalizeArabic(rawName),
    rest,
    args
  };
}

export function truncate(text, max) {
  const s = String(text ?? '');
  if (s.length <= max) return s;
  return `${s.slice(0, Math.max(0, max - 1))}…`;
}

export function formatNumber(n) {
  const num = Number(n) || 0;
  return num.toLocaleString('en-US');
}

export function parsePositiveInt(s, max = 1_000_000_000) {
  const clean = normalizeDigits(String(s ?? '')).replace(/[^\d]/g, '');
  if (!clean) return null;
  const n = Number(clean);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(Math.trunc(n), max);
}

/** يستخرج أول معرف مستخدم من الإشارات أو الرسالة المردود عليها */
export function extractTargetJid({ mentioned = [], quotedParticipant = null, sender = null } = {}) {
  for (const j of mentioned) {
    if (j && j !== sender) return j;
  }
  if (quotedParticipant && quotedParticipant !== sender) return quotedParticipant;
  return null;
}

export function jidUser(jid) {
  if (!jid) return '';
  return String(jid).split('@')[0].split(':')[0];
}
