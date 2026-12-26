/**
 * ملف: src/lib/stellar-media.js
 * الوظيفة: جلب الوسائط من Dazai API (https://dazai-api.vercel.app) الذي
 *          يغلّف خدمة Stellar Labs بمفتاحها — فالبوت لا يحمل أي مفتاح.
 *          يُستخدم في أوامر الأوامر (plugins/stellar-media.js) وفي ترحيب
 *          الأعضاء الجدد (handler.onParticipants) عبر صورة welcome2.
 */

import { dazaiApiBase, dazaiApiKey } from './dazai-api.js';

const MEDIA_TIMEOUT_MS = 20000;
export const WELCOME_TIMEOUT_MS = 12000;

/** صورة افتراضية لترحيب المجموعات حين يتعذّر جلب صورة العضو */
export const DEFAULT_WELCOME_AVATAR = 'https://placehold.co/300x300.png?text=Dazai';

/** خلفية صورة الترحيب welcome2 — Stellar يشترط background، وتُقبل من cfg.welcomeBackground */
export const DEFAULT_WELCOME_BACKGROUND =
  'https://cdn.jsdelivr.net/gh/haiderbyte/dazai-whatsapp-bot@main/assets/menu.jpg';

/**
 * يجلب وسائط ثنائية من Dazai API.
 * @returns {Promise<{ok: true, buffer: Buffer, contentType: string} | {ok: false, error: object, status?: number}>}
 */
export async function dazaiMediaFor(deps, path, params = {}) {
  const { cfg, env = process.env, fetchImpl = fetch, timeoutMs = MEDIA_TIMEOUT_MS } = deps || {};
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
    return { ok: false, error: { code: 'bad_url', message: 'رابط Dazai API غير صالح' } };
  }

  const headers = { accept: 'image/*,video/*,audio/*,*/*', 'user-agent': 'dazai-whatsapp-bot/1.10.12' };
  const key = dazaiApiKey(cfg, env);
  if (key) headers['x-api-key'] = key;

  let res;
  try {
    res = await fetchImpl(url, {
      method: 'GET',
      headers,
      signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined,
    });
  } catch (err) {
    const name = err?.name || '';
    if (name === 'TimeoutError' || name === 'AbortError') {
      return { ok: false, error: { code: 'timeout', message: 'انتهت مهلة الاتصال بـ Dazai API' } };
    }
    return { ok: false, error: { code: 'network', message: 'تعذّر الاتصال بـ Dazai API' } };
  }

  const contentType = String(res?.headers?.get?.('content-type') || '').split(';')[0].trim();

  if (!res.ok || contentType.startsWith('application/json')) {
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    const error =
      body && typeof body === 'object' && body.error
        ? body.error
        : { code: `http_${res.status}`, message: `Dazai API رجع خطأ (${res.status})` };
    return { ok: false, error, status: res.status };
  }

  let buffer;
  try {
    buffer = Buffer.from(await res.arrayBuffer());
  } catch {
    return { ok: false, error: { code: 'bad_body', message: 'تعذّر قراءة الوسائط من Dazai API' } };
  }
  if (!buffer.length) {
    return { ok: false, error: { code: 'empty', message: 'Dazai API رجع ملفًا فارغًا' } };
  }
  return { ok: true, buffer, contentType };
}

/** ينظّف اسمًا ليُمرّر في رابط (اسم عضو أو مجموعة) */
export function cleanName(raw, max = 60) {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/**
 * يبني بيانات صورة ترحيب welcome2 لعضو جديد عبر الـAPI.
 * @param {{cfg:object, env?:object, fetchImpl?:Function}} deps
 * @param {{name:string, group?:string, count?:number, avatar?:string}} info
 */
export async function buildWelcomeImage(deps, info = {}) {
  const name = cleanName(info.name, 60);
  if (!name) return { ok: false, error: { code: 'invalid_input', message: 'اسم العضو مطلوب' } };
  const avatar = /^https?:\/\//i.test(String(info.avatar || '')) ? String(info.avatar) : DEFAULT_WELCOME_AVATAR;
  const rawBackground = info.background || deps?.cfg?.welcomeBackground || '';
  const background = /^https?:\/\//i.test(String(rawBackground)) ? String(rawBackground) : DEFAULT_WELCOME_BACKGROUND;
  return dazaiMediaFor(
    { ...deps, timeoutMs: deps?.timeoutMs ?? WELCOME_TIMEOUT_MS },
    '/api/welcome',
    {
      name,
      group: cleanName(info.group, 80) || 'المجموعة',
      count: Number.isFinite(info.count) && info.count >= 0 ? info.count : 1,
      avatar,
      background,
    },
  );
}
