/**
 * ملف: src/lib/calc.js
 * الوظيفة: حاسبة آمنة تحسب التعابير الرياضية بدون eval أو new Function.
 * تدعم: + - * / % ^ ( ) والأرقام العربية والكسور العشرية والسالبة.
 * سبب وجودها: تشغيل نص المستخدم مباشرةً في JS خطر (حقن أوامر)، لذلك نحلّل
 * التعبير يدويًا عبر محلّل نزولي بسيط (recursive descent).
 */

import { normalizeDigits } from './text.js';

const MAX_LEN = 120;

/** يحوّل رموز الحساب العربية/الشائعة إلى رموز ASCII */
export function normalizeExpression(input) {
  return normalizeDigits(String(input ?? ''))
    .replace(/[×✕✖]/g, '*')
    .replace(/[÷]/g, '/')
    .replace(/[−–—]/g, '-')
    .replace(/[٪]/g, '%')
    .replace(/\s+/g, '');
}

/** يقسم النص إلى رموز (أرقام، عمليات، أقواس) ويتجاهل أي رمز غير مسموح بإرجاع خطأ */
function tokenize(expr) {
  const tokens = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) num += expr[i++];
      if ((num.match(/\./g) || []).length > 1) throw new Error('رقم غير صالح');
      const value = Number(num);
      if (!Number.isFinite(value)) throw new Error('رقم غير صالح');
      tokens.push({ type: 'num', value });
      continue;
    }
    if ('+-*/%^()'.includes(ch)) {
      tokens.push({ type: ch });
      i += 1;
      continue;
    }
    throw new Error('رمز غير مسموح');
  }
  return tokens;
}

/**
 * يحسب تعبيرًا رياضيًا بأمان.
 * @param {string} input التعبير (مثل «12*(3+4)» أو «١٥ ÷ ٣»)
 * @returns {{ ok: true, value: number } | { ok: false, error: string }}
 */
export function safeCalc(input) {
  try {
    const raw = String(input ?? '').trim();
    if (!raw) return { ok: false, error: 'اكتب عملية حسابية' };
    const expr = normalizeExpression(raw);
    if (!expr) return { ok: false, error: 'اكتب عملية حسابية' };
    if (expr.length > MAX_LEN) return { ok: false, error: 'التعبير طويل جدًا' };

    const tokens = tokenize(expr);
    let pos = 0;

    // القاعدة: expression := term (('+'|'-') term)*
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];

    function parseExpression() {
      let left = parseTerm();
      while (peek()?.type === '+' || peek()?.type === '-') {
        const op = next().type;
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    }

    function parseTerm() {
      let left = parsePower();
      while (['*', '/', '%'].includes(peek()?.type)) {
        const op = next().type;
        const right = parsePower();
        if (op === '*') left *= right;
        else if (op === '/') {
          if (right === 0) throw new Error('القسمة على صفر');
          left /= right;
        } else {
          if (right === 0) throw new Error('القسمة على صفر');
          left %= right;
        }
      }
      return left;
    }

    function parsePower() {
      const base = parseUnary();
      if (peek()?.type === '^') {
        next();
        const exp = parsePower(); // يمين-ترابطي
        if (Math.abs(exp) > 1000) throw new Error('الأس كبير جدًا');
        return base ** exp;
      }
      return base;
    }

    function parseUnary() {
      if (peek()?.type === '+') {
        next();
        return parseUnary();
      }
      if (peek()?.type === '-') {
        next();
        return -parseUnary();
      }
      return parsePrimary();
    }

    function parsePrimary() {
      const tok = next();
      if (!tok) throw new Error('تعبير ناقص');
      if (tok.type === 'num') return tok.value;
      if (tok.type === '(') {
        const val = parseExpression();
        if (next()?.type !== ')') throw new Error('قوس غير مغلق');
        return val;
      }
      throw new Error('رمز في مكان غير متوقع');
    }

    const result = parseExpression();
    if (pos !== tokens.length) throw new Error('زيادة في التعبير');
    if (!Number.isFinite(result)) throw new Error('النتيجة غير صالحة');
    // تقريب لطيف للكسور الطويلة
    const rounded = Math.round(result * 1e10) / 1e10;
    return { ok: true, value: rounded };
  } catch (err) {
    return { ok: false, error: err?.message || 'تعبير غير صالح' };
  }
}
