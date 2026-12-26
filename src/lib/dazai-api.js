/**
 * ملف: src/lib/dazai-api.js
 * الوظيفة: عميل صغير لـ Dazai API الخاص بالمالك (https://dazai-api.vercel.app).
 *         يعمل بلا أي مفتاح (هوية anon بحد يومي أصغر في الخدمة)؛ وإن وُجد
 *         DAZAI_API_KEY أو config.dazaiApiKey يُرسل في ترويسة x-api-key لرفع الحد.
 *         يرسل GET JSON بمهلة 15 ثانية، ويرجع دائمًا:
 *         { ok: true, data, error: null } أو { ok: false, data: null, error: { code, message } }.
 */

export const DAZAI_API_URL = 'https://dazai-api.vercel.app';
export const DAZAI_TIMEOUT_MS = 15000;

/** يقرأ المفتاح الاختياري: DAZAI_API_KEY أولًا ثم config.dazaiApiKey */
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

/** الخدمة تعمل بلا مفتاح الآن، فالدالة تبقى للتوافق وتعيد true دائمًا */
export function hasDazaiKey() {
  return true;
}

/** لم تعد هناك رسالة «مفتاح ناقص»؛ المفتاح اختياري */
export function missingKeyMessage() {
  return '';
}

/** للتوافق مع الاستيرادات القديمة: لا تنبيه ولا حاجة له */
export async function notifyMissingKey() {
  return false;
}

export function resetMissingKeyNotice() {
  /* بلا حالة */
}

/**
 * طلب GET من Dazai API (بلا مفتاح إلزامي).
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

  const headers = {
    accept: 'application/json',
    'user-agent': 'dazai-whatsapp-bot/1.10.8'
  };
  if (key) headers['x-api-key'] = key;

  let res;
  try {
    res = await fetchImpl(url, {
      method: 'GET',
      headers,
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
    case 'timeout':
      return 'Dazai API تأخّر وما ردّ. جرّب بعد شوي.';
    case 'network':
      return 'تعذّر الاتصال بـ Dazai API. تحقّق من الإنترنت.';
    case 'not_found':
      return error.message || 'ما لقيت نتيجة.';
    case 'invalid_input':
      return error.message || 'المدخل غير صالح.';
    case 'rate_limited':
      return 'الخدمة وصلت حدّها اليومي المؤقت. جرّب بعد شوي.';
    default:
      return error.message || 'تعذّر جلب البيانات من Dazai API.';
  }
}
