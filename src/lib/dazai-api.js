/**
 * ملف: src/lib/dazai-api.js
 * الوظيفة: عميل صغير لـ Dazai API الخاص بالمالك (https://dazai-api.vercel.app).
 *         يرسل GET JSON بترويسة x-api-key، المفتاح من DAZAI_API_KEY في .env
 *         أو من config.dazaiApiKey، بمهلة 15 ثانية، ويرجع دائمًا:
 *         { ok: true, data, error: null } أو { ok: false, data: null, error: { code, message } }.
 */

export const DAZAI_API_URL = 'https://dazai-api.vercel.app';
export const DAZAI_TIMEOUT_MS = 15000;
export const MISSING_KEY_MESSAGE =
  'مفتاح Dazai API غير مضبوط. أضف DAZAI_API_KEY في ملف .env (من ملف المفاتيح) ثم أعد تشغيل البوت.';

/** يقرأ المفتاح: متغير البيئة DAZAI_API_KEY أولًا ثم إعداد البوت dazaiApiKey */
export function dazaiApiKey(cfg, env = process.env) {
  const fromEnv = env && env.DAZAI_API_KEY ? String(env.DAZAI_API_KEY).trim() : '';
  if (fromEnv) return fromEnv;
  const fromCfg = cfg && cfg.dazaiApiKey ? String(cfg.dazaiApiKey).trim() : '';
  return fromCfg;
}

/** رابط الخدمة الأساسي بلا شرطة أخيرة */
export function dazaiApiBase(cfg) {
  const raw = cfg && cfg.dazaiApiUrl ? String(cfg.dazaiApiUrl).trim() : '';
  const base = (raw || DAZAI_API_URL).replace(/\/+$/, '');
  return base || DAZAI_API_URL;
}

export function hasDazaiKey(cfg, env = process.env) {
  return Boolean(dazaiApiKey(cfg, env));
}

export function missingKeyMessage() {
  return MISSING_KEY_MESSAGE;
}

let lastMissingNotice = 0;

/** لإعادة ضبط تهدئة تنبيه المفتاح الناقص (للاختبارات) */
export function resetMissingKeyNotice() {
  lastMissingNotice = 0;
}

/**
 * ينبّه المالك مرة كل دقيقة (بحد أقصى) أن مفتاح Dazai API ناقص.
 * لا يرسل شيئًا لغير المالك حتى لا يزعج المجموعات.
 */
export async function notifyMissingKey(ctx) {
  if (!ctx?.isOwner || typeof ctx.reply !== 'function') return false;
  const now = Date.now();
  if (now - lastMissingNotice < 60000) return false;
  lastMissingNotice = now;
  await ctx.reply(MISSING_KEY_MESSAGE);
  return true;
}

/**
 * طلب GET من Dazai API.
 * @param {string} path مثل /api/prayer
 * @param {Record<string, string|number|undefined|null>} params وسائط الاستعلام
 * @param {{ cfg?: object, env?: object, fetchImpl?: Function, timeoutMs?: number }} [opts]
 */
export async function dazaiGet(
  path,
  params = {},
  { cfg, env = process.env, fetchImpl = fetch, timeoutMs = DAZAI_TIMEOUT_MS } = {}
) {
  const key = dazaiApiKey(cfg, env);
  if (!key) {
    return {
      ok: false,
      data: null,
      error: { code: 'missing_key', message: MISSING_KEY_MESSAGE }
    };
  }

  let url;
  try {
    const base = dazaiApiBase(cfg);
    const p = String(path || '').startsWith('/') ? String(path) : `/${path || ''}`;
    const u = new URL(p, `${base}/`);
    for (const [k, v] of Object.entries(params || {})) {
      if (v === undefined || v === null || v === '') continue;
      u.searchParams.set(k, String(v));
    }
    url = u.toString();
  } catch {
    return {
      ok: false,
      data: null,
      error: { code: 'bad_url', message: 'رابط Dazai API غير صالح' }
    };
  }

  let res;
  try {
    res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        'x-api-key': key,
        'user-agent': 'dazai-whatsapp-bot/1.10.7'
      },
      signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined
    });
  } catch (err) {
    const name = err?.name || '';
    if (name === 'TimeoutError' || name === 'AbortError') {
      return {
        ok: false,
        data: null,
        error: { code: 'timeout', message: 'انتهت مهلة الاتصال بـ Dazai API (15 ثانية)' }
      };
    }
    return {
      ok: false,
      data: null,
      error: { code: 'network', message: 'تعذّر الاتصال بـ Dazai API' }
    };
  }

  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (!res.ok || (body && body.ok === false)) {
    const errObj = body && typeof body === 'object' && body.error ? body.error : {};
    return {
      ok: false,
      data: null,
      error: {
        code: errObj.code || `http_${res.status}`,
        message: errObj.message || `Dazai API رد بخطأ (${res.status})`,
        status: res.status
      }
    };
  }

  const data = body && typeof body === 'object' && 'data' in body ? body.data : body;
  return { ok: true, data, error: null };
}

/** نسخة مختصرة للاستخدام داخل الأوامر: تقرأ cfg/env/fetchImpl من سياق الرسالة */
export function dazaiGetFor(ctx, path, params = {}) {
  return dazaiGet(path, params, {
    cfg: ctx?.cfg,
    env: ctx?.env || process.env,
    fetchImpl: ctx?.fetchImpl || fetch
  });
}

/** نص عربي مختصر لأخطاء Dazai API */
export function dazaiErrorText(error) {
  if (!error) return 'تعذّر جلب البيانات من Dazai API.';
  switch (error.code) {
    case 'missing_key':
      return MISSING_KEY_MESSAGE;
    case 'timeout':
      return 'Dazai API تأخّر وما ردّ. جرّب بعد شوي.';
    case 'network':
      return 'تعذّر الاتصال بـ Dazai API. تحقّق من الإنترنت.';
    case 'not_found':
      return error.message || 'ما لقيت نتيجة.';
    case 'invalid_input':
      return error.message || 'المدخل غير صالح.';
    default:
      return error.message || 'تعذّر جلب البيانات من Dazai API.';
  }
}
