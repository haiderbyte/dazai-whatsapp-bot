/**
 * ملف: src/plugins/downloads.js
 * الوظيفة: أوامر التحميل بلا أي مفتاح API خارجي:
 *   - تيك توك: مصدر nezuko (api.nezuko-wa.web.id/api/download/tiktok-api، بطلب المالك 29 ديسمبر) ثم Dazai API (/api/dl/tiktok) ثم TikWM العامة ثم Yuki API (/dl/tiktok) كبديل أخير.
 *   - يوتيوب: p.oceansaver.in (طريقة ytdown المنقولة من LoliBot-MD — بلا مفتاح).
 *   - بينترست: Pinterest resource endpoint (طريقة pinterest من LoliBot-MD — بلا مفتاح).
 *   - إنستغرام: مصدر nezuko (api.nezuko-wa.web.id/api/download/instagram-dl، بطلب المالك 29 ديسمبر) ثم سلسلة YukiBot-MD نفسها (api.yuki-wabot.my.id /dl/instagram ثم ootaizumi ثم delirius ثم zenzxz).
 *   - بينترست: مصدر nezuko (api.nezuko-wa.web.id/api/download/pinterest-downloader، بطلب المالك 29 ديسمبر) ثم مورد Pinterest العام.
 * 1.10.28: .انستا تحوّل لسلسلة YukiBot-MD (لأن siputzx صار 404)، و.تيك يجرّب نقطة Yuki كبديل أخير.
 * كل المصادر مجانية وبلا مفاتيح، مع رسائل عربية واضحة عند الفشل.
 * (المصادر مذكورة في CREDITS.md)
 */

import { errFrame } from '../lib/frames.js';
import { truncate } from '../lib/text.js';
import { dazaiErrorText, dazaiGetFor } from '../lib/dazai-api.js';

/** المنصّات التي يتولاها هذا الملف محليًا بلا مفاتيح (للتوافق مع tools.js) */
export const STELLAR_CMD_PLATFORMS = ['tiktok', 'instagram', 'pinterest', 'youtube', 'facebook'];

/** أسماء المنصّات بالعربية */
export const PLATFORM_LABELS = {
  tiktok: 'تيك توك',
  instagram: 'إنستغرام',
  pinterest: 'بينترست',
  youtube: 'يوتيوب',
  facebook: 'فيسبوك'
};

/** نقطة Yuki API ومفتاحها العام كما في YukiBot-MD (settings.js) */
export const YUKI_API = 'https://api.yuki-wabot.my.id';
export const YUKI_KEY = 'YukiBot-MD';

/** نقاط API nezuko التي أرسلها المالك (29 ديسمبر) */
export const NEZUKO_API_BASE = 'https://api.nezuko-wa.web.id';
export const NEZUKO_INSTAGRAM_API = `${NEZUKO_API_BASE}/api/download/instagram-dl`;
export const NEZUKO_PINTEREST_API = `${NEZUKO_API_BASE}/api/download/pinterest-downloader`;
export const NEZUKO_TIKTOK_API = `${NEZUKO_API_BASE}/api/download/tiktok-api`;

/** روابط صفحات التواصل (ليست ملف وسائط) — تُتجاهل عند استخراج الوسائط */
const SOCIAL_PAGE_RE = /^https?:\/\/(?:[^/]+\.)?(?:facebook\.com|fb\.watch|fb\.com|instagram\.com|instagr\.am|pinterest\.[a-z.]+|pin\.it)\//i;
function isSocialPageLink(url) {
  return SOCIAL_PAGE_RE.test(String(url || ''));
}

/** مهلة كل طلب خارجي */
const TIMEOUT_MS = 12000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

/** يكتشف المنصّة من الرابط */
export function detectPlatform(url) {
  const u = String(url ?? '').toLowerCase();
  if (/(?:tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com|douyin\.com)/.test(u)) return 'tiktok';
  if (/(?:instagram\.com|instagr\.am)/.test(u)) return 'instagram';
  if (/(?:pinterest\.[a-z.]+|pin\.it)/.test(u)) return 'pinterest';
  if (/(?:youtube\.com|youtu\.be)/.test(u)) return 'youtube';
  if (/(?:facebook\.com|fb\.watch|fb\.com)/.test(u)) return 'facebook';
  return null;
}

/** كاش قصير (5 دقائق) لروابط التحميل المتكررة — إعادة الرابط نفسه تكون فورية */
const DOWNLOAD_CACHE_TTL = 5 * 60 * 1000;
const downloadCache = new Map();
function cacheGetDownload(key) {
  const hit = downloadCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > DOWNLOAD_CACHE_TTL) {
    downloadCache.delete(key);
    return null;
  }
  return hit.value;
}
function cacheSetDownload(key, value) {
  downloadCache.set(key, { at: Date.now(), value });
  while (downloadCache.size > 200) downloadCache.delete(downloadCache.keys().next().value);
}
export function clearDownloadCache() {
  downloadCache.clear();
}

/** شورت كود منشور إنستغرام من الرابط (p/reel/reels/tv) أو null */
export function instagramShortcode(link) {
  const m = String(link || '').match(/instagram\.com\/(?:[^/?#]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,})/i);
  if (!m) return null;
  const type = m[1].toLowerCase();
  return { type: type === 'reels' ? 'reel' : type, code: m[2] };
}

/**
 * روابط إنستغرام المختصرة (/share/XXXX) ترفضها واجهات التحميل بخطأ 400 لأنها بلا شورت كود،
 * فنقرأ الصفحة/نتبع إعادة التوجيه ونحوّلها للرابط الرسمي /reel/<code>/ أو /p/<code>/.
 * النتيجة تُحفظ في الكاش؛ وأي فشل يرجع الرابط الأصلي كما هو.
 */
export async function resolveInstagramLink(link, { fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  const raw = String(link || '').trim();
  if (!raw) return raw;
  if (!/(?:instagram\.com|instagr\.am)\//i.test(raw)) return raw;
  const known = instagramShortcode(raw);
  if (known && !/\/share\//i.test(raw)) return raw;
  const cacheKey = `igresolve:${raw}`;
  const cached = cacheGetDownload(cacheKey);
  if (cached) return cached;
  let resolved = raw;
  try {
    const res = await fetchImpl(raw, {
      redirect: 'follow',
      headers: {
        'user-agent': UA,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'ar,en;q=0.8'
      },
      signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined
    });
    const finalUrl = String(res?.url || raw);
    let html = '';
    try {
      html = await res.text();
    } catch {
      html = '';
    }
    let found = instagramShortcode(finalUrl);
    let type = found?.type;
    let code = found?.code;
    if (!code && html) {
      const meta =
        html.match(/<meta[^>]+(?:property|name)=["']og:url["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i)?.[1] ||
        '';
      const fromMeta = instagramShortcode(meta);
      if (fromMeta) {
        type = fromMeta.type;
        code = fromMeta.code;
      } else {
        const j = html.match(/"shortcode"\s*:\s*"([A-Za-z0-9_-]{5,})"/);
        if (j) {
          code = j[1];
          type = /\/reel\//i.test(html) ? 'reel' : 'p';
        } else {
          const m = html.match(/instagram\.com\/(?:[^/\s"']+\/)?(reel|reels|p|tv)\/([A-Za-z0-9_-]{5,})/i);
          if (m) {
            type = m[1].toLowerCase() === 'reels' ? 'reel' : m[1].toLowerCase();
            code = m[2];
          }
        }
      }
    }
    if (code) resolved = `https://www.instagram.com/${type || 'reel'}/${code}/`;
  } catch {
    resolved = raw;
  }
  cacheSetDownload(cacheKey, resolved);
  return resolved;
}

/** يرجّع أفضل خطأ للتقرير: نفضّل خطأ خدمة (http/empty) على خطأ شبكة خام */
function preferError(errors) {
  const list = (errors || []).filter(Boolean);
  const pick = list.find((e) => e.code && e.code !== 'network') || list[0] || Object.assign(new Error('empty'), { code: 'empty' });
  const e = new Error(pick.message || 'empty');
  e.code = pick.code || 'empty';
  if (pick.status) e.status = pick.status;
  return e;
}

/** أول نتيجة ناجحة من عدة وعود متوازية؛ عند فشلها كلها يرمي بأفضل خطأ */
function firstSuccess(tasks) {
  return new Promise((resolve, reject) => {
    if (!tasks.length) {
      reject(Object.assign(new Error('empty'), { code: 'empty' }));
      return;
    }
    let pending = tasks.length;
    const errors = [];
    for (const task of tasks) {
      Promise.resolve()
        .then(task)
        .then(
          (value) => {
            if (value) {
              resolve(value);
            } else {
              errors.push(Object.assign(new Error('empty'), { code: 'empty' }));
              pending -= 1;
              if (!pending) reject(preferError(errors));
            }
          },
          (err) => {
            errors.push(err);
            pending -= 1;
            if (!pending) reject(preferError(errors));
          }
        );
    }
  });
}

/** رسالة عربية واضحة حسب رمز الخطأ */
export function downloadErrorMessage(err) {
  const code = err?.code;
  if (code === 'timeout') return 'خدمة التحميل تأخرت وما ردّت. جرّب بعد شوي.';
  if (code === 'http') return 'خدمة التحميل ردّت بخطأ. يمكن الرابط مو صحيح أو الخدمة متوقفة مؤقتًا.';
  if (code === 'empty' || code === 'no_media') return 'ما لقيت وسائط في هذا الرابط.';
  if (code === 'network') return 'تعذّر الاتصال بخدمة التحميل. تحقّق من الإنترنت.';
  if (code === 'bad_input') return 'اكتب رابطًا صحيحًا.';
  return 'تعذّر تنزيل هذا الرابط حاليًا، جرّب رابطًا آخر أو بعد شوي.';
}

/** طلب JSON مع مهلة وتحويل الأخطاء لرموز موحّدة */
async function fetchJson(url, { headers = {}, fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  let res;
  try {
    res = await fetchImpl(url, {
      headers: { accept: 'application/json', 'user-agent': UA, ...headers },
      signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined
    });
  } catch (err) {
    const name = err?.name || '';
    if (name === 'TimeoutError' || name === 'AbortError') {
      const e = new Error('timeout');
      e.code = 'timeout';
      throw e;
    }
    const e = new Error('network');
    e.code = 'network';
    throw e;
  }
  if (!res.ok) {
    const e = new Error(`http_${res.status}`);
    e.code = 'http';
    e.status = res.status;
    throw e;
  }
  try {
    return await res.json();
  } catch {
    const e = new Error('bad_json');
    e.code = 'empty';
    throw e;
  }
}

/** يرسل الوسائط المستخرجة: فيديو أولًا ثم الصور */
async function sendMedia(ctx, out, platform) {
  const label = PLATFORM_LABELS[platform] || platform;
  const caption = `📥 ${label}${out.title ? ` — ${truncate(out.title, 80)}` : ''}`;
  const images = Array.isArray(out.images) ? out.images.filter(Boolean) : [];
  let sent = 0;

  if (out.video) {
    try {
      await ctx.outbound.send(
        ctx.jid,
        { video: { url: out.video }, mimetype: 'video/mp4', caption },
        { quoted: ctx.msg }
      );
      sent += 1;
    } catch (err) {
      ctx.logger?.warn?.({ err: err?.message }, 'فشل إرسال فيديو التحميل');
      try {
        await ctx.outbound.send(
          ctx.jid,
          { document: { url: out.video }, mimetype: 'video/mp4', fileName: `${platform}.mp4`, caption },
          { quoted: ctx.msg }
        );
        sent += 1;
      } catch (e2) {
        ctx.logger?.warn?.({ err: e2?.message }, 'فشل إرسال مستند التحميل');
      }
    }
  }

  for (let i = 0; i < images.length && i < 10; i += 1) {
    try {
      const content = { image: { url: images[i] }, caption: sent === 0 && i === 0 ? caption : undefined };
      await ctx.outbound.send(ctx.jid, content, { quoted: ctx.msg });
      sent += 1;
    } catch (err) {
      ctx.logger?.warn?.({ err: err?.message }, 'فشل إرسال صورة التحميل');
    }
  }

  if (!sent) {
    if (out.video) {
      return ctx.reply(`ما قدرت أرسل الملف مباشرة، هذا رابط التحميل:\n${out.video}`);
    }
    return ctx.reply(errFrame('ما قدرت أرسل الوسائط من هذا الرابط. جرّب رابطًا ثاني.', 'تحميل'));
  }
  return null;
}

// ---------------------------------------------------------------------------
// تيك توك: Dazai API أولًا ثم TikWM العامة ثم Yuki API
// ---------------------------------------------------------------------------

/**
 * تحميل تيك توك عبر Dazai API (/api/dl/tiktok) — بلا مفتاح.
 * يرجع null إذا أرسل الفيديو، أو كائن الخطأ إذا فشل (ليجرب TikWM).
 */
export async function runDazaiTiktok(ctx, link) {
  await ctx.outbound?.typing?.(ctx.jid);
  const res = await dazaiGetFor(ctx, '/api/dl/tiktok', { url: link });
  if (!res.ok || !res.data?.video) {
    ctx.logger?.warn?.({ err: res.error?.message }, 'فشل تحميل تيك توك من Dazai API، نجرب TikWM');
    return res.error || { code: 'empty', message: 'ما لقيت فيديو' };
  }
  const d = res.data;
  return sendMedia(ctx, { video: d.video, title: d.title }, 'tiktok');
}

/** تحميل تيك توك مباشرة من TikWM العامة (بلا مفتاح) */
export async function runTikwmTiktok(ctx, link) {
  const url = `https://www.tikwm.com/api/?url=${encodeURIComponent(link)}`;
  const payload = await fetchJson(url, { fetchImpl: ctx.fetchImpl || fetch });
  if (!payload || payload.code !== 0 || !payload.data?.play) {
    const e = new Error('empty');
    e.code = 'empty';
    throw e;
  }
  const d = payload.data;
  const abs = (v) => (typeof v !== 'string' || !v ? null : v.startsWith('http') ? v : `https://www.tikwm.com${v.startsWith('/') ? '' : '/'}${v}`);
  return sendMedia(ctx, { video: abs(d.play), title: d.title }, 'tiktok');
}

/** تحميل تيك توك عبر Yuki API (/dl/tiktok) — نفس نقطة YukiBot-MD (بديل أخير) */
export async function runYukiTiktok(ctx, link) {
  const payload = await fetchJson(
    `${YUKI_API}/dl/tiktok?url=${encodeURIComponent(link)}&key=${encodeURIComponent(YUKI_KEY)}`,
    { fetchImpl: ctx.fetchImpl || fetch }
  );
  const d = payload?.status ? payload.data : null;
  const list = Array.isArray(d?.dl) ? d.dl : d?.dl ? [d.dl] : [];
  if (!d || !list.length) {
    const e = new Error('empty');
    e.code = 'empty';
    throw e;
  }
  if (d.type === 'image') {
    return sendMedia(ctx, { images: list.slice(0, 10), title: d.title }, 'tiktok');
  }
  return sendMedia(ctx, { video: list[0], title: d.title }, 'tiktok');
}

// ---------------------------------------------------------------------------
// تيك توك: مصدر nezuko (بطلب المالك 29 ديسمبر) أولًا ثم Dazai API ثم TikWM ثم Yuki
// ---------------------------------------------------------------------------

/** يستخرج الفيديو (HD ثم SD) من رد nezuko tiktok-api: { success, title, author, quality, qualities:{hd,sd}, download } */
export function parseNezukoTiktok(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const flag = payload.success ?? payload.status ?? payload.ok;
  if (flag === false || flag === 'false' || flag === 0) return null;
  const q = payload.qualities && typeof payload.qualities === 'object' ? payload.qualities : {};
  const video = [
    payload.download,
    q.hd, q.HD, q.sd, q.SD,
    payload.video, payload.hd, payload.sd
  ].find((u) => typeof u === 'string' && /^https?:\/\//i.test(u)) || '';
  const images = [];
  for (const key of ['images', 'photos']) {
    const arr = payload[key];
    if (!Array.isArray(arr)) continue;
    for (const it of arr) {
      const u = typeof it === 'string' ? it : it?.url;
      if (typeof u === 'string' && /^https?:\/\//i.test(u) && !images.includes(u)) images.push(u);
    }
  }
  if (!video && !images.length) return null;
  return {
    video: video || null,
    images: images.slice(0, 10),
    title: String(payload.title || payload.caption || payload.desc || '').trim().slice(0, 120)
  };
}

/** تحميل تيك توك عبر مصدر nezuko (tiktok-api) — يرجع null إذا أرسل، أو كائن خطأ ليكمل للبديل */
export async function runNezukoTiktok(ctx, link) {
  try {
    const payload = await fetchJson(`${NEZUKO_TIKTOK_API}?url=${encodeURIComponent(link)}`, { fetchImpl: ctx.fetchImpl || fetch });
    const out = parseNezukoTiktok(payload);
    if (!out) return Object.assign(new Error('empty'), { code: 'empty' });
    return sendMedia(ctx, { video: out.video || undefined, images: out.images, title: out.title }, 'tiktok');
  } catch (err) {
    return err;
  }
}

// ---------------------------------------------------------------------------
// يوتيوب: p.oceansaver.in (فكرة ytdown من LoliBot-MD)
// ---------------------------------------------------------------------------

const YT_REGEX = /^((?:https?:)?\/\/)?((?:www|m|music)\.)?(?:youtube\.com|youtu\.be)\/(?:watch\?v=)?(?:embed\/)?(?:v\/)?(?:shorts\/)?([a-zA-Z0-9_-]{11})/;

export function youtubeId(link) {
  const m = String(link || '').match(YT_REGEX);
  return m ? m[3] : null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** يجلب رابط تحميل يوتيوب من oceansaver (بلا مفتاح) */
export async function fetchYoutubeLink(link, format = '360', { fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const id = youtubeId(link);
  if (!id) {
    const e = new Error('bad_input');
    e.code = 'bad_input';
    throw e;
  }
  const fmt = /^(360|480|720|1080|mp3)$/.test(String(format)) ? String(format) : '360';
  const headers = {
    origin: 'https://y2down.cc',
    referer: 'https://y2down.cc/',
    'user-agent': UA
  };
  const start = await fetchJson(
    `https://p.oceansaver.in/ajax/download.php?format=${encodeURIComponent(fmt)}&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`,
    { headers, fetchImpl, timeoutMs }
  );
  if (!start?.success || !start.id) {
    const e = new Error(start?.message || 'empty');
    e.code = 'empty';
    throw e;
  }
  for (let i = 0; i < 20; i += 1) {
    await sleep(1000);
    const pr = await fetchJson(
      `https://p.oceansaver.in/ajax/progress.php?id=${encodeURIComponent(start.id)}`,
      { headers, fetchImpl, timeoutMs }
    );
    if (pr?.download_url && pr.success) {
      return {
        url: pr.download_url,
        title: start.title || 'فيديو يوتيوب',
        audio: fmt === 'mp3'
      };
    }
    if (pr && !pr.success && pr.text && pr.progress === 1000) break;
  }
  const e = new Error('timeout');
  e.code = 'timeout';
  throw e;
}

// ---------------------------------------------------------------------------
// بينترست: Pinterest resource endpoint (فكرة pinterest من LoliBot-MD)
// ---------------------------------------------------------------------------

export function pinterestPinId(link) {
  const s = String(link || '');
  // 1.13.4: روابط بينترست الجديدة فيها اسم قبل المعرف: /pin/coffee--12345/ → نأخذ الرقم
  const m = s.match(/\/pin\/(?:[^/?#]*--)?(\d+)/) || s.match(/\/pin\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

/**
 * 1.13.4: يستخرج وسائط بينترست من HTML صفحة البين نفسها (بلا أي API):
 *   - og:video / og:image
 *   - روابط mp4 داخل JSON الصفحة (video_list)
 *   - صور originals من i.pinimg.com
 * يرجع [{ url, type: 'image'|'video', title }].
 */
export function parsePinterestHtml(html) {
  const raw = String(html || '');
  const items = [];
  if (!raw) return items;
  const seen = new Set();
  const decode = (v) =>
    String(v || '')
      .replace(/&amp;/g, '&')
      .replace(/&#x2F;/gi, '/')
      .replace(/\\u002F/gi, '/')
      .replace(/\\\//g, '/')
      .replace(/&quot;/g, '"')
      .trim();
  const meta = (prop) => {
    const a = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i');
    const b = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i');
    return decode(raw.match(a)?.[1] || raw.match(b)?.[1] || '');
  };
  const title = decode(meta('og:title') || raw.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '')
    .replace(/\s+/g, ' ')
    .slice(0, 100);
  const add = (url, type) => {
    const u = decode(url);
    if (!/^https?:\/\//i.test(u) || seen.has(u) || isSocialPageLink(u)) return;
    if (/\.m3u8(?:[?#]|$)/i.test(u)) return;
    const isMedia =
      /\.(?:jpe?g|png|webp|gif|mp4|mov|webm)(?:[?#]|$)/i.test(u) || /(?:pinimg\.com|v\d*\.pinimg)/i.test(u);
    if (!isMedia) return;
    seen.add(u);
    items.push({
      url: u,
      type: type === 'video' || /\.(?:mp4|mov|webm)(?:[?#]|$)/i.test(u) ? 'video' : 'image',
      title
    });
  };
  for (const prop of ['og:video:secure_url', 'og:video:url', 'og:video', 'twitter:player:stream']) {
    const v = meta(prop);
    if (v) {
      add(v, 'video');
      break;
    }
  }
  const img = meta('og:image') || meta('og:image:url') || meta('twitter:image');
  if (img) add(img, 'image');
  for (const m of raw.matchAll(/"url"\s*:\s*"((?:https?:)?(?:\\\/|\/)[^"]+?\.(?:mp4|mov|webm)[^"]*)"/gi)) {
    add(m[1], 'video');
  }
  for (const m of raw.matchAll(/"url"\s*:\s*"(https:(?:\\\/|\/)[^"]*pinimg[^"]*)"/gi)) {
    const u = decode(m[1]);
    if (/\/originals\//i.test(u)) add(u, 'image');
  }
  const videos = items.filter((it) => it.type === 'video');
  const images = items.filter((it) => it.type !== 'video');
  return [...videos, ...images].slice(0, 10);
}

/**
 * 1.13.4: يقرأ صفحة البين مباشرة (يتابع pin.it المختصر) ويستخرج الوسائط بـparsePinterestHtml.
 * لو ما فيه وسائط ووجد معرف بين، يعيد المحاولة على رابط البين الرسمي.
 */
export async function fetchPinterestHtml(link, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const raw = String(link || '').trim();
  if (!raw) return [];
  const headers = {
    'user-agent': UA,
    accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'accept-language': 'ar,en;q=0.8'
  };
  const getPage = async (url) => {
    try {
      const res = await fetchImpl(url, {
        redirect: 'follow',
        headers,
        signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined
      });
      if (!res?.ok) return { html: '', finalUrl: String(res?.url || url) };
      return { html: await res.text(), finalUrl: String(res?.url || url) };
    } catch {
      return { html: '', finalUrl: url };
    }
  };
  const first = await getPage(raw);
  let items = parsePinterestHtml(first.html);
  if (items.length) return items;
  const pinId = pinterestPinId(first.finalUrl) || pinterestPinId(raw);
  if (pinId && !new RegExp(`/pin/${pinId}/?$`).test(first.finalUrl)) {
    const second = await getPage(`https://www.pinterest.com/pin/${pinId}/`);
    items = parsePinterestHtml(second.html);
  }
  return items;
}

/** يجلب وسائط بينترست: مصدر nezuko أولًا (بطلب المالك 29 ديسمبر) ثم مورد Pinterest العام (بلا مفتاح) */
export async function fetchPinterest(link, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  try {
    const payload = await fetchJson(`${NEZUKO_PINTEREST_API}?url=${encodeURIComponent(link)}`, { fetchImpl, timeoutMs });
    const items = parseNezukoPinterest(payload);
    if (items.length) {
      const video = items.find((it) => it.type === 'video')?.url || null;
      const images = items.filter((it) => it.type !== 'video').map((it) => it.url);
      return { title: items[0].title || '', images, video };
    }
  } catch {
    /* نجرب مصدر Pinterest العام بعدها */
  }
  let target = link;
  // روابط pin.it المختصرة تتحول لإعادة توجيه؛ نتبعها بهدوء إن أمكن
  if (/pin\.it\//i.test(target)) {
    try {
      const head = await fetchImpl(target, {
        redirect: 'follow',
        headers: { 'user-agent': UA },
        signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined
      });
      if (head?.url) target = head.url;
    } catch {
      /* نكمل بالرابط الأصلي */
    }
  }
  const pinId = pinterestPinId(target);
  if (!pinId) {
    const e = new Error('bad_input');
    e.code = 'bad_input';
    throw e;
  }
  // جلب الصفحة الرئيسية لاستخراج الكوكيز (مثل كود pinterest في LoliBot-MD)
  let cookie = '';
  try {
    const home = await fetchImpl('https://www.pinterest.com/', {
      headers: { 'user-agent': UA, accept: 'text/html' },
      signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined
    });
    const raw = home?.headers?.get?.('set-cookie') || '';
    if (raw) cookie = raw.split(',').map((c) => c.split(';')[0].trim()).filter(Boolean).join('; ');
  } catch {
    /* بلا كوكيز قد يرفض Pinterest؛ نكمل */
  }
  const data = JSON.stringify({ options: { field_set_key: 'detailed', id: pinId }, context: {} });
  const url = `https://www.pinterest.com/resource/PinResource/get/?source_url=${encodeURIComponent(`/pin/${pinId}/`)}&data=${encodeURIComponent(data)}&_=${Date.now()}`;
  const payload = await fetchJson(url, {
    headers: {
      referer: 'https://www.pinterest.com/',
      'x-pinterest-appstate': 'active',
      'x-requested-with': 'XMLHttpRequest',
      ...(cookie ? { cookie } : {})
    },
    fetchImpl,
    timeoutMs
  });
  const pd = payload?.resource_response?.data;
  if (!pd) {
    const e = new Error('empty');
    e.code = 'empty';
    throw e;
  }
  const out = { title: pd.title || pd.grid_title || '', images: [], video: null };
  if (pd.videos?.video_list) {
    const formats = Object.values(pd.videos.video_list).sort((a, b) => (b.width || 0) - (a.width || 0));
    if (formats[0]?.url) out.video = formats[0].url;
  }
  if (pd.images?.orig?.url && !out.video) out.images.push(pd.images.orig.url);
  if (out.video && pd.images?.orig?.url) out.images.push(pd.images.orig.url);
  if (!out.video && !out.images.length) {
    const e = new Error('empty');
    e.code = 'empty';
    throw e;
  }
  return out;
}

// ---------------------------------------------------------------------------
// إنستغرام: سلسلة YukiBot-MD (api.yuki-wabot ثم ootaizumi ثم delirius ثم zenzxz)
// ---------------------------------------------------------------------------

/**
 * يستخرج وسائط Instagram من رد مصدر nezuko (شكل التوثيق: { success, type, caption, author, items:[{kind, download_url, cover_url...}] })
 * أو أي شكل شائع آخر ({ result/data/results ... }) — يرجع { video, images, title } أو null.
 */
export function parseNezukoInstagram(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const flag = payload.success ?? payload.status ?? payload.ok;
  if (flag === false || flag === 'false' || flag === 0) return null;
  const videos = [];
  const images = [];
  const rest = [];
  let title = '';
  const seen = new Set();
  const add = (list, url) => {
    const s = String(url || '').trim();
    if (!/^https?:\/\//i.test(s) || seen.has(s) || isSocialPageLink(s)) return;
    seen.add(s);
    list.push(s);
  };
  const walk = (node, key = '', depth = 0, hint = '') => {
    if (node == null || depth > 8) return;
    if (typeof node === 'string') {
      const k = key.toLowerCase();
      const s = node.trim();
      if (!title && /^(title|caption|text|description|username|full_name)$/.test(k) && s && !/^https?:\/\//i.test(s)) {
        title = s.replace(/\s+/g, ' ').slice(0, 100);
        return;
      }
      if (!/^https?:\/\//i.test(s)) return;
      // صور الحساب والأغلفة ليست الوسائط المطلوبة
      if (/(?:avatar|profile|thumb|cover|thumbnail)/.test(k)) return;
      if (isSocialPageLink(s)) return;
      const isVideoExt = /\.(?:mp4|mov|webm|m4v)(?:[?#]|$)/i.test(s);
      const isImageExt = /\.(?:jpe?g|png|webp|gif)(?:[?#]|$)/i.test(s);
      if (hint === 'video' || isVideoExt || /(?:video|reel|mp4|play)/.test(k)) add(videos, s);
      else if (hint === 'image' || isImageExt || /(?:image|photo|img|picture|pic)/.test(k)) add(images, s);
      else if (/(?:download|url|link|src|media)/.test(k)) add(rest, s);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, key, depth + 1, hint);
      return;
    }
    if (typeof node === 'object') {
      const t = String(node.type || node.kind || node.media_type || node.mimetype || '').toLowerCase();
      let nextHint = hint;
      if (node.isVideo === true || node.is_video === true || t === 'video' || t === 'reel' || /^video\//.test(t)) nextHint = 'video';
      else if (node.isVideo === false || node.is_video === false || t === 'image' || t === 'photo' || /^image\//.test(t)) nextHint = 'image';
      for (const [ek, ev] of Object.entries(node)) walk(ev, ek, depth + 1, nextHint);
    }
  };
  walk(payload);
  const video = videos[0] || null;
  let finalImages = images.filter((u) => u !== video);
  if (!video && !finalImages.length && rest.length) finalImages = rest.filter((u) => u !== video);
  if (!video && !finalImages.length) return null;
  return { video, images: finalImages.slice(0, 10), title };
}

/** يجلب وسائط إنستغرام من مصدر nezuko (يرجع null عند الفشل ليكمل لباقي المصادر) */
export async function fetchNezukoInstagram(link, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  try {
    const payload = await fetchJson(`${NEZUKO_INSTAGRAM_API}?url=${encodeURIComponent(link)}`, { fetchImpl, timeoutMs });
    return parseNezukoInstagram(payload);
  } catch {
    return null;
  }
}

/**
 * يستخرج عناصر بينترست من رد مصدر nezuko (شكل التوثيق: { download, success, title, type })
 * أو أي شكل شائع آخر، ويرجع مصفوفة { url, type: 'image'|'video', title }.
 */
export function parseNezukoPinterest(payload) {
  if (!payload || typeof payload !== 'object') return [];
  const flag = payload.success ?? payload.status ?? payload.ok;
  if (flag === false || flag === 'false' || flag === 0) return [];
  const items = [];
  const seen = new Set();
  let title = '';
  const push = (url, type, name) => {
    const s = String(url || '').trim();
    if (!/^https?:\/\//i.test(s) || seen.has(s) || isSocialPageLink(s)) return;
    seen.add(s);
    items.push({ url: s, type: type === 'video' ? 'video' : 'image', title: name || '' });
  };
  const videoExt = /\.(?:mp4|mov|webm|m4v)(?:[?#]|$)/i;
  const walk = (node, key = '', depth = 0, hint = '') => {
    if (node == null || depth > 8) return;
    if (typeof node === 'string') {
      const k = key.toLowerCase();
      const s = node.trim();
      if (k === 'title' && s && !/^https?:\/\//i.test(s)) {
        if (!title) title = s.replace(/\s+/g, ' ').slice(0, 100);
        return;
      }
      if (!/^https?:\/\//i.test(s)) return;
      if (/(?:avatar|profile|thumb|thumbnail|cover)/.test(k)) return;
      if (isSocialPageLink(s)) return;
      if (/(?:download|url|link|src|media|image|video|file)/.test(k) || hint) {
        const type = hint === 'video' || videoExt.test(s) || /(?:video|mp4|play)/.test(k) ? 'video' : 'image';
        push(s, type, title);
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, key, depth + 1, hint);
      return;
    }
    if (typeof node === 'object') {
      const t = String(node.type || node.kind || node.media_type || node.mimetype || '').toLowerCase();
      let nextHint = hint;
      if (node.isVideo === true || node.is_video === true || t === 'video' || t === 'reel' || /^video\//.test(t)) nextHint = 'video';
      else if (node.isVideo === false || node.is_video === false || t === 'image' || t === 'photo' || /^image\//.test(t)) nextHint = 'image';
      for (const [ek, ev] of Object.entries(node)) walk(ev, ek, depth + 1, nextHint);
    }
  };
  walk(payload);
  return items.map((it) => ({ ...it, title: it.title || title })).slice(0, 10);
}

/** يجلب وسائط إنستغرام: يحوّل الرابط المختصر أولًا ثم يسأل كل المصادر بالتوازي (أول نجاح يفوز) */
export async function fetchInstagram(link, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const cacheKey = `ig:${link}`;
  const cached = cacheGetDownload(cacheKey);
  if (cached) return cached;
  const resolved = await resolveInstagramLink(link, { fetchImpl, timeoutMs: Math.min(timeoutMs, 8000) }).catch(() => link);
  const enc = encodeURIComponent(resolved);
  const sources = [
    {
      url: `${NEZUKO_INSTAGRAM_API}?url=${enc}`,
      pick: (r) => parseNezukoInstagram(r)
    },
    {
      url: `${YUKI_API}/dl/instagram?url=${enc}&key=${encodeURIComponent(YUKI_KEY)}`,
      pick: (r) => {
        const item = Array.isArray(r?.data) ? r.data[0] : null;
        if (!item?.url) return null;
        const isVideo = !/\.(?:jpe?g|png|webp)(?:\?|$)/i.test(String(item.url));
        return { url: item.url, isVideo, title: '' };
      }
    },
    {
      url: `https://api.ootaizumi.web.id/downloader/instagram/v1?url=${enc}`,
      pick: (r) => {
        const item = r?.result?.media?.[0];
        if (!item?.url) return null;
        return { url: item.url, isVideo: Boolean(item.isVideo), title: r.result.metadata?.author || '' };
      }
    },
    {
      url: `https://api.delirius.online/download/instagram?url=${enc}`,
      pick: (r) => {
        const item = Array.isArray(r?.data) ? r.data[0] : null;
        if (!item?.url) return null;
        const type = String(item.type || '').toLowerCase();
        const isVideo = type === 'video' || (!type && /\.mp4(?:\?|$)/i.test(String(item.url)));
        return { url: item.url, isVideo, title: '' };
      }
    },
    {
      url: `https://api.zenzxz.my.id/download/instagram?url=${enc}`,
      pick: (r) => {
        const item = r?.result;
        if (!item?.url) return null;
        const type = String(item.type || '').toLowerCase();
        const isVideo = item.is_video === true || type === 'video' || /\.mp4(?:\?|$)/i.test(String(item.url));
        return { url: item.url, isVideo, title: item.username || '' };
      }
    }
  ];
  const result = await firstSuccess(
    sources.map((source) => async () => {
      const payload = await fetchJson(source.url, { fetchImpl, timeoutMs });
      const found = source.pick(payload);
      if (found?.url) {
        return {
          video: found.isVideo ? found.url : null,
          images: found.isVideo ? [] : [found.url],
          title: found.title || ''
        };
      }
      if (found && (found.video || (Array.isArray(found.images) && found.images.length))) {
        return { video: found.video || null, images: found.images || [], title: found.title || '' };
      }
      throw Object.assign(new Error('empty'), { code: 'empty' });
    })
  );
  cacheSetDownload(cacheKey, result);
  return result;
}

/**
 * يجمّع روابط الوسائط من رد مصدر فيسبوك بأي شكل شائع
 * (data/result/urls/links وغيرها). يرجع { video, images, title } أو null.
 */
export function extractFacebookMedia(payload) {
  const videos = [];
  const images = [];
  let title = '';
  const seen = new Set();
  const add = (arr, url) => {
    if (typeof url !== 'string') return;
    const s = url.trim();
    if (!/^https?:\/\//i.test(s) || seen.has(s)) return;
    if (/(?:facebook\.com|fb\.watch|fb\.com)\/(?:[^/]+\/)?(?:posts|videos|watch|photo|permalink|share|reel)?\/?$/.test(s)) return;
    seen.add(s);
    arr.push(s);
  };
  const walk = (node, key = '', depth = 0) => {
    if (node == null || depth > 6) return;
    if (typeof node === 'string') {
      const k = key.toLowerCase();
      if (!title && /^(title|caption|message|desc|description)$/.test(k)) title = node.slice(0, 200);
      if (/\.(?:jpe?g|png|webp|gif)(?:[?#]|$)/i.test(node) || /image|photo|thumb|pic|img/.test(k)) add(images, node);
      else if (/\.(?:mp4|mov|webm|mkv)(?:[?#]|$)/i.test(node) || /video|mp4|hd|sd|play|url|link/.test(k)) add(videos, node);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, key, depth + 1);
      return;
    }
    if (typeof node === 'object') {
      if (!title) {
        for (const tk of ['title', 'caption', 'message', 'desc', 'description']) {
          if (typeof node[tk] === 'string' && node[tk].trim()) {
            title = node[tk].trim().slice(0, 200);
            break;
          }
        }
      }
      for (const [k, v] of Object.entries(node)) walk(v, k, depth + 1);
    }
  };
  walk(payload);
  if (!videos.length && !images.length) return null;
  const video = videos[0] || null;
  return { video, images: images.slice(0, 10), title };
}

/**
 * تحميل فيسبوك من مصادر عامة مجانية بلا مفتاح (قد تفشل حسب الرابط أو حجب المصدر).
 * يجرّب أكثر من مصدر بالتسلسل ويرمي خطأ برمز عربي عند فشلها كلها.
 */
export async function fetchFacebook(link, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  if (!/(?:facebook\.com|fb\.watch|fb\.com)/i.test(String(link || ''))) {
    const e = new Error('bad_input');
    e.code = 'bad_input';
    throw e;
  }
  const encoded = encodeURIComponent(link);
  const sources = [
    `https://api.siputzx.my.id/api/d/facebook?url=${encoded}`,
    `https://api.akuari.my.id/downloader/fbvideo?link=${encoded}`,
    `https://api.siputzx.my.id/api/d/fbdl?url=${encoded}`
  ];
  let lastErr = null;
  for (const url of sources) {
    try {
      const payload = await fetchJson(url, { fetchImpl, timeoutMs });
      const out = extractFacebookMedia(payload);
      if (out && (out.video || out.images.length)) return out;
      lastErr = Object.assign(new Error('empty'), { code: 'empty' });
    } catch (err) {
      lastErr = err;
    }
  }
  const e = new Error(lastErr?.message || 'empty');
  e.code = lastErr?.code || 'empty';
  throw e;
}

/**
 * يشغّل التحميل لمنصّة معيّنة بلا أي مفتاح.
 */
export async function runPlatformDownload(ctx, rawInput, { platformHint = null } = {}) {
  const raw = String(rawInput ?? '').trim();
  const prefix = ctx.cfg.prefixes?.[0] || '.';
  if (!raw) {
    return ctx.reply(`اكتب الرابط بعد الأمر، مثال: ${prefix}تيك https://vt.tiktok.com/xxxx`);
  }
  const match = raw.match(/https?:\/\/\S+/i);
  const link = match ? match[0] : '';
  if (!link) return ctx.reply('اكتب رابطًا صحيحًا يبدأ بـ https://');

  const platform = platformHint || detectPlatform(link);
  if (!platform || !STELLAR_CMD_PLATFORMS.includes(platform)) {
    return ctx.reply('الروابط المدعومة هنا: تيك توك، إنستغرام، بينترست، يوتيوب، فيسبوك.');
  }

  await ctx.outbound?.typing?.(ctx.jid);
  let error = null;
  try {
    if (platform === 'tiktok') {
      // 1.12.1: مصدر nezuko (tiktok-api) أولًا ثم Dazai API ثم TikWM ثم Yuki
      error = await runNezukoTiktok(ctx, link);
      if (!error) return null;
      error = await runDazaiTiktok(ctx, link);
      if (!error) return null;
      try {
        return await runTikwmTiktok(ctx, link);
      } catch (e) {
        error = e;
      }
      try {
        return await runYukiTiktok(ctx, link);
      } catch (e) {
        error = e;
      }
    } else if (platform === 'youtube') {
      const wantsAudio = /^\s*(صوت|اغنيه|أغنيه|audio|mp3)\b/i.test(String(ctx.rest || '')) || /^\s*(صوت|اغنيه|أغنيه|audio|mp3)\b/i.test(raw);
      const out = await fetchYoutubeLink(link, wantsAudio ? 'mp3' : '360', { fetchImpl: ctx.fetchImpl || fetch });
      if (out.audio) {
        await ctx.outbound.send(ctx.jid, { audio: { url: out.url }, mimetype: 'audio/mpeg' }, { quoted: ctx.msg });
        return null;
      }
      return sendMedia(ctx, { video: out.url, title: out.title }, 'youtube');
    } else if (platform === 'pinterest') {
      const out = await fetchPinterest(link, { fetchImpl: ctx.fetchImpl || fetch });
      return sendMedia(ctx, out, 'pinterest');
    } else if (platform === 'instagram') {
      const out = await fetchInstagram(link, { fetchImpl: ctx.fetchImpl || fetch });
      return sendMedia(ctx, out, 'instagram');
    } else if (platform === 'facebook') {
      const out = await fetchFacebook(link, { fetchImpl: ctx.fetchImpl || fetch });
      return sendMedia(ctx, out, 'facebook');
    }
  } catch (err) {
    error = err;
  }

  ctx.logger?.warn?.({ err: error?.message, code: error?.code, platform }, 'فشل التحميل');
  const msg = downloadErrorMessage(error);
  return ctx.reply(errFrame(msg, 'تحميل'));
}

const platformCommand = (platform, name, aliases, usage) => ({
  id: platform,
  name,
  aliases,
  category: 'tools',
  description: `تحميل فيديو/صور من ${PLATFORM_LABELS[platform]} (بلا مفتاح)`,
  usage,
  async run(ctx) {
    return runPlatformDownload(ctx, ctx.rest, { platformHint: platform });
  }
});

export const downloadCommands = [
  platformCommand('tiktok', 'تيك', ['تيكتوك', 'تيك_توك', 'tiktok', 'tk'], '.تيك <رابط>'),
  platformCommand('instagram', 'انستا', ['انستقرام', 'انستغرام', 'instagram', 'ig'], '.انستا <رابط>'),
  platformCommand('pinterest', 'بينترست', ['بنترست', 'بينتر', 'pinterest', 'pin'], '.بينترست <رابط>'),
  platformCommand('youtube', 'يوتيوب', ['يتيوب', 'yt', 'youtube'], '.يوتيوب <رابط>'),
  platformCommand('facebook', 'فيس', ['فيسبوك', 'فيس_بوك', 'facebook', 'fb'], '.فيس <رابط>')
];
