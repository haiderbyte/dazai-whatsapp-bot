/**
 * ملف: src/plugins/yuki-11026.js
 * أوامر منقولة من YukiBot-MD (https://github.com/iamDestroy/YukiBot-MD — MIT) بكودها ونقاط الـAPI نفسها:
 *  - .فيس (cmds/downloads/facebook.js: قراءة صفحة الريل/الفيديو واستخراج browser_native_hd_url/sd_url)
 *  - .بين (كان .بينترست — cmds/downloads/pinterest.js: fare.ink /dl/pin و/search/pin، ومصدر nezuko pinterest-downloader أولًا)
 *  - .سناب (nezuko snapchat) و.فيلم (nezuko movies-download + movies-search)
 *  - .يوتيوب صوت/فيديو (ytmp3.js/ytmp4.js: api.lempi.lat/dl/yta و/dl/ytv بمفتاح montekey28)
 *  - .تحميل العام (يوجّه حسب المنصّة: فيسبوك، بينترست، يوتيوب، تيك توك، إنستغرام، تويتر، ميديا فاير، درايف)
 *  - .حمل (nezuko all-download-media-v3 يكتشف المنصّة تلقائيًا) وهو أيضًا احتياطي .تحميل عند الفشل
 *  - .تطبيق (ومرادفه .apk): تحميل تطبيق أندرويد APK بالاسم أو معرّف الحزمة أو رابط جوجل بلاي (nezuko app-download + app-search)
 *  - .اغنيه (يوتيوب_اغاني): أغنية MP3 من يوتيوب ميوزك بالرابط أو الاسم مع أزرار الجودة (nezuko youtube-music-download)
 *  - .كتاب: بحث وتحميل كتب PDF/EPUB/TXT (nezuko book-search + book-download) بدل المصدر القديم
 *  - .تحسين: تحسين جودة صورة مردود عليها/مرسلة مع الأمر (nezuko image-upscale، POST multipart، مضاعف 2 أو 4)
 *  - .وايفو (anime/waifu.js)، .اتشدي (utils/hd.js)، .جيت_كلون (utils/gitclone.js)، .تفاعل_انمي (anime/shares.js)
 *  - أوامر المالك: .تنفيذ_كود (owner/exec.js) و.امر_نظام (owner/exec2.js)
 */
import { errFrame, frame, DIVIDER, ORN } from '../lib/frames.js';
import { parseNezukoPinterest, fetchInstagram, resolveInstagramLink, fetchPinterest as fetchPinterestResource, fetchPinterestHtml } from './downloads.js';
// 1.13.1: yt-dlp أولًا في .تحميل لكل المواقع المدعومة
import { tryYtDlpDownload } from './ytdlp.js';
import { fetchVideoInfo } from '../lib/ytdlp.js';
import { normalizeArabic, truncate } from '../lib/text.js';
import { reactToCommand } from './stickers.js';
import { promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, exec as childExec } from 'node:child_process';
import { promisify } from 'node:util';
import { format as utilFormat } from 'node:util';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const YUKI_API = 'https://api.yuki-wabot.my.id';
const YUKI_KEY = 'YukiBot-MD';
const PIN_DL = 'https://fare.ink/dl/pin';
const PIN_SEARCH = 'https://fare.ink/search/pin';
const YT_AUDIO = 'https://api.lempi.lat/dl/yta';
const YT_VIDEO = 'https://api.lempi.lat/dl/ytv';
const YT_KEY = 'montekey28';
const NEZUKO_BASE = 'https://api.nezuko-wa.web.id';
const NEZUKO_FB_API = `${NEZUKO_BASE}/api/download/facebook-api`;
const NEZUKO_PIN_API = `${NEZUKO_BASE}/api/download/pinterest-downloader`;
const NEZUKO_SNAP_API = `${NEZUKO_BASE}/api/download/snapchat`;
const NEZUKO_MOVIE_API = `${NEZUKO_BASE}/api/download/movies-download`;
const NEZUKO_MOVIES_SEARCH = `${NEZUKO_BASE}/api/search/movies-search`;
const NEZUKO_ALL_API = `${NEZUKO_BASE}/api/download/all-download-media-v3`;
const NEZUKO_APP_API = `${NEZUKO_BASE}/api/download/app-download`;
const NEZUKO_APP_SEARCH = `${NEZUKO_BASE}/api/search/app-search`;
const NEZUKO_YT_MUSIC_API = `${NEZUKO_BASE}/api/download/youtube-music-download`;
const NEZUKO_BOOK_SEARCH = `${NEZUKO_BASE}/api/search/book-search`;
const NEZUKO_BOOK_API = `${NEZUKO_BASE}/api/download/book-download`;
const NEZUKO_UPSCALE_API = `${NEZUKO_BASE}/api/tools/image-upscale`;
/** مهلة طلب الفيلم (الـAPI نفسه يأخذ ~5 ثوانٍ) */
const MOVIE_TIMEOUT_MS = 60000;
const NEKOS = 'https://nekos.best/api/v2/';
const VECTORINK = 'https://us-central1-vector-ink.cloudfunctions.net/upscaleImage';
const GITHUB_API = 'https://api.github.com';

const FB_URL_RE = /(?:https?:\/\/)?(?:www\.|m\.|web\.|l\.)?facebook\.com\/[^\s<>"']+|fb\.watch\/[^\s<>"']+/i;
const FB_ID_RE = /\/reel\/(\d+)|[?&]v=(\d+)|\/videos\/(\d+)/;
const FB_SHORT_RE = /\/share\/(?:v|r|p)\/|fb\.watch\//;
const FB_HEADERS = {
  accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'accept-language': 'es-ES,es;q=0.9,en;q=0.8',
  'cache-control': 'no-cache',
  pragma: 'no-cache',
  'sec-fetch-dest': 'document',
  'sec-fetch-mode': 'navigate',
  'sec-fetch-site': 'none',
  'sec-fetch-user': '?1',
  'upgrade-insecure-requests': '1',
  'user-agent': UA
};

function timeoutSignal(ms = 20000) {
  try {
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  } catch {}
  return undefined;
}

async function getJson(url, fetchImpl = fetch, ms = 15000, headers = {}) {
  try {
    const res = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': UA, ...headers }, signal: timeoutSignal(ms) });
    if (!res?.ok) return { ok: false, data: null };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, data: null };
  }
}

function typing(ctx) {
  try {
    const p = ctx.outbound?.typing?.(ctx.jid);
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch {}
}

async function send(ctx, content, quoted = true) {
  try {
    if (!ctx.outbound?.send) return false;
    await ctx.outbound.send(ctx.jid, content, quoted ? { quoted: ctx.msg } : {});
    return true;
  } catch {
    return false;
  }
}

async function react(ctx, emoji) {
  try {
    if (typeof reactToCommand === 'function') await reactToCommand(ctx, emoji);
  } catch {}
}

function pickLink(text) {
  const m = String(text || '').match(/https?:\/\/\S+/i);
  return m ? m[0].replace(/[.,;:!?)]+$/g, '') : '';
}

/** نص الرسالة المردود عليها (لاستخراج الرابط عند الرد بـ .تحميل على رسالة فيها رابط) */
function quotedText(ctx) {
  const q = ctx?.quoted;
  if (!q || typeof q !== 'object') return '';
  return String(
    q.conversation ||
      q.extendedTextMessage?.text ||
      q.imageMessage?.caption ||
      q.videoMessage?.caption ||
      q.documentMessage?.caption ||
      ''
  );
}

// ---------- تويتر/ميديا فاير/درايف (منقولة من yuki.js: twitter.js / mediafire.js / gdrive.js) ----------
export function extractTweetId(link) {
  const m = String(link || '').match(/(?:x|twitter)\.com\/[^/\s]+\/status(?:es)?\/(\d+)/i);
  return m ? m[1] : null;
}

export function extractDriveId(link) {
  const s = String(link || '');
  return s.match(/\/file\/d\/([a-zA-Z0-9_-]+)/)?.[1] || s.match(/[?&]id=([a-zA-Z0-9_-]+)/)?.[1] || null;
}

export function extractMediafireLink(html) {
  const m = String(html || '').match(/id="downloadButton"[^>]*href="([^"]+)"/i) || String(html || '').match(/href="(https:\/\/download[^"]*mediafire\.com[^"]+)"/i);
  return m ? m[1].replace(/&amp;/g, '&') : null;
}

async function fetchTweetMedia(link, fetchImpl = fetch) {
  const id = extractTweetId(link);
  if (!id) return { ok: false };
  const r = await getJson(`https://api.fxtwitter.com/status/${id}`, fetchImpl, 20000);
  const tweet = r.ok ? r.data?.tweet : null;
  if (!tweet) return { ok: false };
  const videos = [];
  const photos = [];
  const media = tweet.media || {};
  for (const v of media.videos || []) if (v?.url) videos.push(v.url);
  for (const ph of media.photos || []) if (ph?.url) photos.push(ph.url);
  for (const item of media.all || []) {
    if (!item?.url) continue;
    if (item.type === 'video' && !videos.includes(item.url)) videos.push(item.url);
    if (item.type === 'photo' && !photos.includes(item.url)) photos.push(item.url);
  }
  return { ok: true, videos, photos, author: tweet.author?.screen_name || tweet.author?.name || '' };
}

async function fetchMediafireFile(link, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(link, { headers: { 'user-agent': UA }, signal: timeoutSignal() });
    if (!res?.ok) return { ok: false };
    const url = extractMediafireLink(await res.text());
    return url ? { ok: true, url } : { ok: false };
  } catch {
    return { ok: false };
  }
}

// ---------- فيسبوك (facebook.js كما هي) ----------
async function fbFetch(url, fetchImpl = fetch, timeout = 45000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetchImpl(url, { redirect: 'follow', headers: FB_HEADERS, signal: controller.signal });
    return { status: res.status, url: res.url, body: await res.text() };
  } finally {
    clearTimeout(timer);
  }
}

const fbUnesc = (s) => String(s || '').replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\\//g, '/');

export function decodeFacebookHtml(input) {
  return String(input || '')
    .replace(/&amp;/g, '&')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

export function parseFacebookVideo(html, id) {
  const h = String(html || '');
  const c = h.includes(`"id":"${id}"`) ? h.slice(h.indexOf(`"id":"${id}"`), h.indexOf(`"id":"${id}"`) + 25000) : h;
  const m = (re) => (c.match(re) || h.match(re))?.[1];
  return decodeFacebookHtml(fbUnesc(
    m(/"browser_native_hd_url":"((?:\\.|[^"\\])+)"/) || m(/"browser_native_sd_url":"((?:\\.|[^"\\])+)"/) || ''
  ));
}

/** نفس getReel: يجرّب صفحات الريل/الفيديو حتى يلقى الرابط المباشر */
export async function getFacebookVideo(text, fetchImpl = fetch) {
  const raw = String(text || '').trim();
  const link = (raw.match(FB_URL_RE)?.[0] || raw.split(/\s+/)[0] || '').replace(/[.,;:!?)]+$/g, '');
  if (!link) return null;
  const source = link.startsWith('http') ? link : `https://${link}`;
  let id = (source.match(FB_ID_RE) || []).slice(1).find(Boolean) || null;
  let html = null;
  if (!id && FB_SHORT_RE.test(source)) {
    const r = await fbFetch(source, fetchImpl).catch(() => null);
    if (r) {
      id = (r.url.match(FB_ID_RE) || []).slice(1).find(Boolean) || String(r.body || '').match(/\/reel\/(\d+)/)?.[1] || null;
      html = r.body;
    }
  }
  if (!id) return null;
  const pages = [...new Set([
    source,
    `https://www.facebook.com/reel/${id}`,
    `https://m.facebook.com/reel/${id}`,
    `https://web.facebook.com/reel/${id}`,
    `https://www.facebook.com/watch/?v=${id}`,
    `https://m.facebook.com/watch/?v=${id}`
  ])];
  if (!html || !parseFacebookVideo(html, id)) {
    html = null;
    for (const page of pages) {
      const r = await fbFetch(page, fetchImpl).catch(() => null);
      if (!r) continue;
      if (/login|two_step_verification/i.test(String(r.url || ''))) continue;
      if (r.body && (r.status === 200 || r.body.includes(`"id":"${id}"`) || r.body.includes('browser_native_hd_url') || r.body.includes('browser_native_sd_url'))) {
        html = r.body;
        break;
      }
    }
  }
  if (!html) return null;
  return {
    videoUrl: parseFacebookVideo(html, id),
    description: decodeFacebookHtml(String(html).match(/property="og:description" content="([^"]+)"/i)?.[1] || '')
  };
}

// ---------- يوتيوب ----------
export function extractYoutubeId(text = '') {
  const raw = String(text || '').trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
  const m = raw.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/|v\/)|[?&]v=)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
}

export function isYoutubeUrl(url = '') {
  return /^(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be)\/.+$/i.test(String(url || ''));
}

async function resolveYoutube(input, fetchImpl = fetch) {
  const raw = String(input || '').trim();
  const id = extractYoutubeId(raw);
  if (id) return `https://youtu.be/${id}`;
  if (isYoutubeUrl(raw)) return raw;
  try {
    const res = await fetchImpl(`https://www.youtube.com/results?search_query=${encodeURIComponent(raw)}`, {
      headers: { 'user-agent': UA, 'accept-language': 'ar,en;q=0.8' },
      signal: timeoutSignal()
    });
    const html = await res.text();
    const m = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    return m ? `https://youtu.be/${m[1]}` : null;
  } catch {
    return null;
  }
}

function parseSizeText(size) {
  if (!size) return null;
  const m = String(size).match(/([\d.,]+)\s*(bytes?|b|kb|kib|mb|mib|gb|gib)/i);
  if (!m) return null;
  let v = m[1].includes(',') && m[1].includes('.') ? m[1].replace(/,/g, '') : m[1].replace(',', '.');
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = m[2].toLowerCase();
  const mult = { b: 1, byte: 1, bytes: 1, kb: 1024, kib: 1024, mb: 1024 ** 2, mib: 1024 ** 2, gb: 1024 ** 3, gib: 1024 ** 3 };
  return Math.round(n * (mult[unit] || 1));
}

export function parsePinterest(result) {
  if (!result?.status || !result?.resultado?.url) return null;
  const d = result.resultado;
  const name = d.filename || '';
  const url = d.url || '';
  const isVideo = /\.mp4(?:$|\?)/i.test(name) || /\.mp4(?:$|\?)/i.test(url);
  return { type: isVideo ? 'video' : 'image', url, title: d.titulo || null, author: d.autor || null, filename: name || `pin.${isVideo ? 'mp4' : 'jpg'}` };
}

export function parsePinterestSearch(result) {
  if (!result?.status || !Array.isArray(result?.results)) return [];
  return result.results
    .filter((d) => d?.descarga)
    .map((d) => ({ image: d.descarga, title: d.titulo || null, name: d.autor || null, isVideo: String(d.tipo || '').toLowerCase() === 'video' || /\.mp4(?:$|\?)/i.test(d.descarga || '') }));
}

export function parseNezukoFacebook(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const flag = payload.success ?? payload.status ?? payload.ok;
  if (flag === false || flag === 'false' || flag === 0) return null;
  const hd = [];
  const videos = [];
  const images = [];
  const rest = [];
  let title = '';
  const seen = new Set();
  const isPageLink = (u) => /^https?:\/\/(?:[^/]+\.)?(?:facebook\.com|fb\.watch|fb\.com)\//i.test(String(u || ''));
  const add = (list, url) => {
    const str = String(url || '').trim();
    if (!/^https?:\/\//i.test(str) || seen.has(str) || isPageLink(str)) return;
    seen.add(str);
    list.push(str);
  };
  const walk = (node, key = '', depth = 0) => {
    if (node == null || depth > 8) return;
    if (typeof node === 'string') {
      const k = key.toLowerCase();
      const str = node.trim();
      if (!title && /^(title|caption|description|desc)$/.test(k) && str && !/^https?:\/\//i.test(str)) {
        title = str.slice(0, 120);
        return;
      }
      if (!/^https?:\/\//i.test(str)) return;
      if (/(?:thumb|thumbnail|image|photo|cover|pic)/.test(k)) {
        add(images, str);
        return;
      }
      const isVideoExt = /\.(?:mp4|mov|webm)(?:[?#]|$)/i.test(str);
      const isImageExt = /\.(?:jpe?g|png|webp|gif)(?:[?#]|$)/i.test(str);
      if (isImageExt) {
        add(images, str);
        return;
      }
      if (/(?:^|_)hd|high/.test(k)) {
        add(hd, str);
        return;
      }
      if (isVideoExt || /(?:video|sd|mp4|play|download)/.test(k)) {
        add(videos, str);
        return;
      }
      if (/(?:url|link|src|media)/.test(k)) add(rest, str);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, key, depth + 1);
      return;
    }
    if (typeof node === 'object') {
      for (const [ek, ev] of Object.entries(node)) walk(ev, ek, depth + 1);
    }
  };
  walk(payload);
  const video = [...hd, ...videos, ...rest][0] || null;
  const finalImages = images.filter((u) => u !== video).slice(0, 5);
  if (!video && !finalImages.length) return null;
  return { video, images: finalImages, title };
}

/** مصدر فيسبوك من API nezuko (بطلب المالك 29 ديسمبر) — يرجع null عند الفشل */
export async function fetchNezukoFacebook(link, fetchImpl = fetch) {
  const res = await getJson(`${NEZUKO_FB_API}?url=${encodeURIComponent(link)}`, fetchImpl, 45000);
  if (!res.ok) return null;
  return parseNezukoFacebook(res.data);
}

async function downloadFacebook(ctx, link) {
  const fetchImpl = ctx.fetchImpl || fetch;
  let media = await fetchNezukoFacebook(link, fetchImpl).catch(() => null);
  if (!media || (!media.video && !(media.images || []).length)) {
    // الاحتياطي: قراءة صفحة الريل/الفيديو (طريقة YukiBot-MD)
    const target = await getFacebookVideo(link, fetchImpl).catch(() => null);
    if (target?.videoUrl) media = { video: target.videoUrl, images: [], title: target.description || '' };
  }
  if (!media || (!media.video && !(media.images || []).length)) {
    return ctx.reply(errFrame('ما قدرت أطلع الفيديو من هذا الرابط. جرّب رابطًا آخر أو بعد شوي.', 'فيس'));
  }
  const title = decodeFacebookHtml(media.title || '').trim();
  const caption = `📘 فيسبوك${title ? ` — ${truncate(title, 80)}` : ''}`;
  if (media.video) {
    const ok = await send(ctx, { video: { url: media.video }, caption, mimetype: 'video/mp4', fileName: 'fb.mp4' });
    if (ok) return null;
  }
  let sent = 0;
  for (const url of (media.images || []).slice(0, 5)) {
    if (await send(ctx, { image: { url }, caption: sent === 0 && !media.video ? caption : undefined })) sent += 1;
  }
  if (sent) return null;
  if (media.video) return ctx.reply(frame('📘 فيسبوك', ['ما قدرت أرسل الفيديو مباشرة، هذا الرابط:', media.video]));
  return ctx.reply(errFrame('ما قدرت أرسل وسائط فيسبوك. جرّب رابطًا آخر أو بعد شوي.', 'فيس'));
}

// ---------- بينترست: قائمة اختيار للوسائط (nezuko أولًا ثم fare.ink) ----------
const PIN_CACHE = new Map();
const PIN_CACHE_TTL = 10 * 60 * 1000;
function pinCacheKey(ctx) {
  return String(ctx.jid || ctx.groupId || 'default');
}
function setPinCache(ctx, items) {
  const now = Date.now();
  for (const [k, v] of PIN_CACHE) if (now - v.at > PIN_CACHE_TTL) PIN_CACHE.delete(k);
  PIN_CACHE.set(pinCacheKey(ctx), { items, at: now });
  while (PIN_CACHE.size > 100) PIN_CACHE.delete(PIN_CACHE.keys().next().value);
}
export function getPinPick(ctx, index) {
  const key = pinCacheKey(ctx);
  const entry = PIN_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > PIN_CACHE_TTL) {
    PIN_CACHE.delete(key);
    return null;
  }
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= entry.items.length) return null;
  return entry.items[i];
}
export function clearPinCache() {
  PIN_CACHE.clear();
}

export async function fetchPinterestMediaItems(link, fetchImpl = fetch) {
  // 1) مصدر nezuko (بطلب المالك 29 ديسمبر)
  const res = await getJson(`${NEZUKO_PIN_API}?url=${encodeURIComponent(link)}`, fetchImpl, 30000);
  const items = res.ok ? parseNezukoPinterest(res.data) : [];
  if (items.length) return items.map((it) => ({ url: it.url, type: it.type, title: it.title || '', author: '' }));
  // 2) 1.13.4: صفحة البين نفسها (og:image/og:video + JSON الصفحة) — بلا أي API وتشتغل لما يسقط المزودون
  try {
    const fromPage = await fetchPinterestHtml(link, { fetchImpl });
    if (fromPage.length) {
      return fromPage.map((it) => ({ url: it.url, type: it.type, title: it.title || '', author: '' }));
    }
  } catch {
    /* نكمل بالاحتياطات */
  }
  // 3) 1.13.4: Pinterest resource API (طريقة LoliBot-MD من downloads.js)
  try {
    const viaResource = await fetchPinterestResource(link, { fetchImpl });
    const list = [];
    if (viaResource?.video) list.push({ url: viaResource.video, type: 'video', title: viaResource.title || '', author: '' });
    for (const img of viaResource?.images || []) {
      if (img && !list.some((x) => x.url === img)) list.push({ url: img, type: 'image', title: viaResource.title || '', author: '' });
    }
    if (list.length) return list;
  } catch {
    /* نكمل بالاحتياط */
  }
  // 4) الاحتياطي الأخير: fare.ink (طريقة YukiBot-MD)
  const fallback = await fetchPinterestDownload(link, fetchImpl).catch(() => null);
  if (fallback?.url) return [{ url: fallback.url, type: fallback.type, title: fallback.title || '', author: fallback.author || '' }];
  return [];
}

async function sendPinterestItem(ctx, item) {
  const caption = `📌 بينترست${item.title ? ` — ${truncate(item.title, 60)}` : ''}${item.author ? `\n👤 ${truncate(item.author, 40)}` : ''}`;
  const ok = item.type === 'video'
    ? await send(ctx, { video: { url: item.url }, caption, mimetype: 'video/mp4', fileName: 'pin.mp4' })
    : await send(ctx, { image: { url: item.url }, caption });
  if (!ok) return ctx.reply(frame('📌 بينترست', ['ما قدرت أرسل الوسائط مباشرة، هذا الرابط:', item.url]));
  return null;
}

async function showPinterestPickList(ctx, items) {
  const rows = items.slice(0, 10).map((it, i) => ({
    id: `pin:pick:${i}`,
    title: `${it.type === 'video' ? '🎬 فيديو' : '🖼️ صورة'} ${i + 1}`,
    description: truncate(it.title || it.author || `خيار ${i + 1}`, 60)
  }));
  const lines = [
    'اختر من القائمة وهو أرسله لك ⬇️',
    `${ORN.star} العدد: ${items.length}`,
    'أو اكتب .بين <الرقم>'
  ];
  if (typeof ctx.replyList === 'function') {
    try {
      return await ctx.replyList({
        title: '📌 بينترست',
        body: frame('📌 بينترست', lines),
        buttonText: 'النتائج',
        sections: [{ title: 'الوسائط', rows }]
      });
    } catch {
      /* البديل النصي تحت */
    }
  }
  const listLines = items.slice(0, 10).map((it, i) =>
    `${i + 1}) ${it.type === 'video' ? 'فيديو' : 'صورة'}${it.title ? ` — ${truncate(it.title, 40)}` : ''}`
  );
  return ctx.reply(frame('📌 بينترست', [...lines, DIVIDER, ...listLines]));
}

async function sendPinterestPick(ctx, index) {
  const item = getPinPick(ctx, index);
  if (!item) return ctx.reply(errFrame('انتهت صلاحية القائمة. أرسل رابط بينترست من جديد.', 'بين'));
  await typing(ctx);
  return sendPinterestItem(ctx, item);
}

/** يحوّل ردود fare.ink (بحث/تحميل) إلى عناصر موحّدة */
export function pinterestSearchItems(list) {
  return (Array.isArray(list) ? list : [])
    .filter((x) => x?.image)
    .map((x) => ({ url: x.image, type: x.isVideo ? 'video' : 'image', title: x.title || '', author: x.name || '' }));
}

async function downloadPinterest(ctx, link) {
  const items = await fetchPinterestMediaItems(link, ctx.fetchImpl || fetch);
  if (!items.length) {
    // 1.13.4: آخر حل — yt-dlp يدعم Pinterest (صورة وفيديو) ويعطي رابط الوسائط المباشر
    try {
      const info = await fetchVideoInfo(link, {
        baseDir: ctx?.cfg?.ytdlp?.baseDir || process.cwd(),
        env: ctx.env || process.env,
        fetchImpl: ctx.fetchImpl || fetch
      });
      const usable = (info.formats || []).filter((f) => f && typeof f.url === 'string' && /^https?:\/\//i.test(f.url));
      const pick =
        usable.find((f) => Number(f.height || 0) > 0 && Number(f.height) <= 720) ||
        usable.find((f) => String(f.vcodec || 'none') === 'none' && /image|jpg|jpeg|png|webp/i.test(`${f.ext || ''} ${f.mime_type || ''}`)) ||
        usable[0];
      if (pick?.url) {
        const isVideo = /video/i.test(String(pick.vcodec || '')) && String(pick.vcodec || 'none') !== 'none';
        const sent = await send(ctx, isVideo
          ? { video: { url: pick.url }, caption: `📌 بينترست${info.title ? ` — ${truncate(info.title, 60)}` : ''}`, mimetype: 'video/mp4', fileName: 'pin.mp4' }
          : { image: { url: pick.url }, caption: `📌 بينترست${info.title ? ` — ${truncate(info.title, 60)}` : ''}` });
        if (sent) return null;
      }
    } catch (err) {
      ctx.logger?.warn?.({ err: err?.message, code: err?.code }, 'فشل yt-dlp في .بين');
    }
    return ctx.reply(errFrame('ما قدرت أطلع محتوى بينترست من هذا الرابط.', 'بين'));
  }
  if (items.length === 1) return sendPinterestItem(ctx, items[0]);
  setPinCache(ctx, items);
  return showPinterestPickList(ctx, items);
}

// ---------- أفلام: بطاقة الفيلم وأزرار الجودات (nezuko movies-download) ----------
export function movieQualityToken(quality) {
  return String(quality || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .slice(0, 16) || 'q';
}

export function formatMovieSize(dl) {
  if (dl?.size && !/^unknown$/i.test(String(dl.size).trim())) return String(dl.size);
  const bytes = Number(dl?.size_bytes);
  if (Number.isFinite(bytes) && bytes > 0) {
    if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
    return `${Math.round(bytes / 1024 ** 2)} MB`;
  }
  return '';
}

/** أسطر بطاقة الفيلم داخل إطار الصندوق (تُستخدم مع ctx.panel) */
export function movieCardLines(movie) {
  const lines = [];
  const meta = [
    movie?.year || null,
    movie?.quality || null,
    movie?.runtime_minutes ? `${movie.runtime_minutes} دقيقة` : null
  ].filter(Boolean).join(' • ');
  if (meta) lines.push(`🎞️ ${meta}`);
  if (movie?.rating) lines.push(`${ORN.star} التقييم: ${movie.rating}${movie.votes ? ` (${movie.votes} صوت)` : ''}`);
  if (Array.isArray(movie?.genres) && movie.genres.length) lines.push(`${ORN.star} النوع: ${movie.genres.slice(0, 4).join('، ')}`);
  const lang = [movie?.language, movie?.translation ? `ترجمة ${movie.translation}` : null].filter(Boolean).join(' • ');
  if (lang) lines.push(`🌐 ${lang}`);
  if (movie?.story) lines.push(DIVIDER, truncate(String(movie.story).replace(/\s+/g, ' ').trim(), 240));
  const list = Array.isArray(movie?.downloads) ? movie.downloads : [];
  if (list.length) {
    lines.push(DIVIDER);
    const seen = new Set();
    for (const d of list) {
      const token = movieQualityToken(d.quality);
      if (seen.has(token)) continue;
      seen.add(token);
      const size = formatMovieSize(d);
      lines.push(`${ORN.star} ${d.quality || 'جودة'}${size ? ` — ${size}` : ''}${d.server ? ` (${d.server})` : ''}`);
      if (seen.size >= 6) break;
    }
    lines.push('اضغط على زر الجودة لتحميلها ⬇️');
  }
  return lines;
}

export function movieQualityButtons(movie) {
  const list = Array.isArray(movie?.downloads) ? movie.downloads : [];
  const seen = new Set();
  const buttons = [];
  for (const d of list) {
    const token = movieQualityToken(d.quality);
    if (seen.has(token)) continue;
    seen.add(token);
    const size = formatMovieSize(d);
    buttons.push({
      id: `film:q:${movie?.id || 'movie'}:${token}`,
      text: truncate(`${d.quality || 'جودة'}${size ? ` · ${size}` : ''}`, 24)
    });
    if (buttons.length >= 6) break;
  }
  return buttons;
}

async function fetchMovie(ctx, param) {
  const p = String(param || '').trim();
  if (!p) return null;
  const url = /^https?:\/\//i.test(p)
    ? `${NEZUKO_MOVIE_API}?url=${encodeURIComponent(p)}`
    : `${NEZUKO_MOVIE_API}?id=${encodeURIComponent(p)}`;
  const res = await getJson(url, ctx.fetchImpl || fetch, MOVIE_TIMEOUT_MS);
  const data = res.ok ? res.data : null;
  if (!data || data.success === false) return null;
  return data;
}

async function showMovieCard(ctx, param) {
  const movie = await fetchMovie(ctx, param);
  const list = Array.isArray(movie?.downloads) ? movie.downloads : [];
  if (!movie || !list.length) {
    return ctx.reply(errFrame('ما لقيت الفيلم أو ما له روابط تحميل. تأكد من الرابط أو جرّب اسم الفيلم.', 'فيلم'));
  }
  const title = movie.title_ar || movie.title || 'فيلم';
  const lines = movieCardLines(movie);
  const buttons = movieQualityButtons(movie);
  if (!buttons.length) return ctx.reply(frame(`🎬 ${truncate(title, 40)}`, lines));
  if (typeof ctx.panel === 'function') {
    return ctx.panel(`🎬 ${truncate(title, 40)}`, lines, { buttons });
  }
  return ctx.reply(frame(`🎬 ${truncate(title, 40)}`, [...lines, ...buttons.map((b) => `⬇️ ${b.text}`)]));
}

async function searchMovies(ctx, query) {
  const res = await getJson(`${NEZUKO_MOVIES_SEARCH}?q=${encodeURIComponent(query)}&limit=8`, ctx.fetchImpl || fetch, 30000);
  const results = res.ok && Array.isArray(res.data?.results) ? res.data.results : [];
  if (!results.length) return ctx.reply(errFrame('ما لقيت فيلم بهذا الاسم. جرّب اسمًا ثانيًا أو رابط صفحة الفيلم.', 'فيلم'));
  if (results.length === 1) return showMovieCard(ctx, results[0].id);
  const rows = results.slice(0, 10).map((r) => ({
    id: `film:s:${r.id}`,
    title: truncate(r.title_ar || r.title || 'فيلم', 24),
    description: truncate([r.year, r.quality, r.rating ? `⭐ ${r.rating}` : null].filter(Boolean).join(' • '), 72)
  }));
  const lines = [`نتائج البحث عن: ${truncate(query, 40)}`, 'اختر الفيلم من القائمة:'];
  if (typeof ctx.replyList === 'function') {
    try {
      return await ctx.replyList({
        title: '🎬 أفلام',
        body: frame('🎬 بحث الأفلام', lines),
        buttonText: 'النتائج',
        sections: [{ title: 'الأفلام', rows }]
      });
    } catch {
      /* البديل النصي تحت */
    }
  }
  const fallbackLines = results.slice(0, 5).map((r, i) =>
    `${i + 1}) ${r.title_ar || r.title}${r.year ? ` (${r.year})` : ''} — .فيلم ${r.id}`
  );
  return ctx.reply(frame('🎬 بحث الأفلام', [...lines, DIVIDER, ...fallbackLines]));
}

async function downloadMovieQuality(ctx, id, qualityToken) {
  const token = String(qualityToken || '').toLowerCase();
  if (!id || !token) return ctx.reply('اختر جودة من أزرار بطاقة الفيلم، أو أرسل رابط الفيلم مع .فيلم');
  const movie = await fetchMovie(ctx, id);
  const list = Array.isArray(movie?.downloads) ? movie.downloads : [];
  const picked =
    list.find((d) => movieQualityToken(d.quality) === token) ||
    list.find((d) => String(d.quality || '').toLowerCase() === token);
  if (!picked?.url) return ctx.reply(errFrame('انتهت صلاحية الاختيار. أرسل رابط الفيلم من جديد.', 'فيلم'));
  const title = movie.title_ar || movie.title || 'فيلم';
  const size = formatMovieSize(picked);
  const sizeBytes = Number(picked.size_bytes) || parseSizeText(picked.size) || 0;
  const caption = `🎬 ${truncate(title, 60)}${movie.year ? ` (${movie.year})` : ''}\n📺 ${picked.quality || ''}${size ? ` · ${size}` : ''}`;
  // إرسال مباشر للأحجام الصغيرة فقط (ملفات الأفلام الكبيرة تحتاج رابطًا مباشرًا)
  const MAX_DIRECT = 64 * 1024 * 1024;
  let sent = false;
  if (!sizeBytes || sizeBytes <= MAX_DIRECT) {
    sent = await send(ctx, {
      video: { url: picked.url },
      caption,
      mimetype: 'video/mp4',
      fileName: `movie-${id}-${token}.mp4`
    });
  }
  if (sent) return null;
  return ctx.reply(frame('🎬 تحميل الفيلم', [
    `${truncate(title, 50)}${movie.year ? ` (${movie.year})` : ''} — ${picked.quality || ''}${size ? ` · ${size}` : ''}`,
    DIVIDER,
    sizeBytes && sizeBytes > MAX_DIRECT
      ? 'الملف كبير على الإرسال المباشر داخل واتساب، هذا رابط التحميل:'
      : 'ما قدرت أرسل الملف مباشرة، هذا رابط التحميل:',
    picked.url
  ]));
}

async function downloadSnapchat(ctx, link) {
  const res = await getJson(`${NEZUKO_SNAP_API}?url=${encodeURIComponent(link)}`, ctx.fetchImpl || fetch, 45000);
  const payload = res.ok ? res.data : null;
  if (!payload || payload.success === false) {
    return ctx.reply(errFrame('ما قدرت أطلع فيديو السناب من هذا الرابط. جرّب رابطًا آخر أو بعد شوي.', 'سناب'));
  }
  const d = payload.data && typeof payload.data === 'object' ? payload.data : payload;
  const url = [d.download, d.url, d.video, d.hd, d.sd].find((u) => typeof u === 'string' && /^https?:\/\//i.test(u)) || '';
  const title = String(d.title || '').trim();
  if (!url) return ctx.reply(errFrame('ما لقيت فيديو في رابط السناب.', 'سناب'));
  const caption = `👻 سناب${title ? ` — ${truncate(title, 70)}` : ''}`;
  const isImage = /\.(?:jpe?g|png|webp)(?:[?#]|$)/i.test(url);
  const ok = isImage
    ? await send(ctx, { image: { url }, caption })
    : await send(ctx, { video: { url }, caption, mimetype: 'video/mp4', fileName: 'snap.mp4' });
  if (ok) return null;
  return ctx.reply(frame('👻 سناب', ['ما قدرت أرسل الفيديو مباشرة، هذا الرابط:', url]));
}

async function downloadYoutube(ctx, input, mode) {
  const url = await resolveYoutube(input, ctx.fetchImpl || fetch);
  if (!url) return ctx.reply(errFrame('ما لقيت فيديو يوتيوب مطابق. جرّب رابطًا مباشرًا أو اسمًا أوضح.', 'يوتيوب'));
  const fetchImpl = ctx.fetchImpl || fetch;
  if (mode === 'audio') {
    const res = await getJson(`${YT_AUDIO}?url=${encodeURIComponent(url)}&apikey=${YT_KEY}`, fetchImpl, 60000);
    const media = res.ok && res.data?.status && res.data?.descarga?.url ? res.data.descarga : null;
    if (!media) return ctx.reply(errFrame('ما قدرت أحمّل الصوت. جرّب بعد شوي.', 'يوتيوب'));
    let buf = null;
    try {
      const audioRes = await fetchImpl(media.url, { headers: { 'user-agent': UA } });
      if (audioRes?.ok) buf = Buffer.from(await audioRes.arrayBuffer());
    } catch {}
    if (!buf?.length) return ctx.reply(errFrame('ما قدرت أنزّل ملف الصوت.', 'يوتيوب'));
    const ok = await send(ctx, { audio: buf, mimetype: 'audio/mpeg', fileName: media.archivo || 'audio.mp3' });
    if (!ok) return ctx.reply(errFrame('ما قدرت أرسل الصوت.', 'يوتيوب'));
    return null;
  }
  const res = await getJson(`${YT_VIDEO}?url=${encodeURIComponent(url)}&apikey=${YT_KEY}`, fetchImpl, 60000);
  const d = res.ok ? res.data : null;
  if (!d?.status || !d?.descarga?.url) return ctx.reply(errFrame('ما قدرت أحمّل الفيديو. جرّب بعد شوي.', 'يوتيوب'));
  const size = parseSizeText(d.descarga.tamaño);
  const fileName = `${String(d.titulo || 'video').replace(/[\\/:*?"<>|]/g, '').slice(0, 80) || 'video'}.mp4`;
  const caption = `🎬 يوتيوب — ${truncate(d.titulo || 'فيديو', 60)}\n📺 ${d.descarga.calidad || '360p'}`;
  if (size && size > 50 * 1024 * 1024) {
    const doc = await send(ctx, { document: { url: d.descarga.url }, mimetype: 'video/mp4', fileName, caption });
    if (!doc) return ctx.reply(frame('🎬 يوتيوب', ['ما قدرت أرسل الفيديو، هذا الرابط:', d.descarga.url]));
    return null;
  }
  if (await send(ctx, { video: { url: d.descarga.url }, mimetype: 'video/mp4', fileName, caption })) return null;
  if (await send(ctx, { document: { url: d.descarga.url }, mimetype: 'video/mp4', fileName, caption })) return null;
  return ctx.reply(frame('🎬 يوتيوب', ['ما قدرت أرسل الفيديو، هذا الرابط:', d.descarga.url]));
}

async function downloadTiktok(ctx, link) {
  const res = await getJson(`${YUKI_API}/dl/tiktok?url=${encodeURIComponent(link)}&key=${encodeURIComponent(YUKI_KEY)}`, ctx.fetchImpl || fetch, 30000);
  const d = res.ok ? res.data : null;
  const dl = Array.isArray(d?.data?.dl) ? d.data.dl : d?.data?.dl ? [d.data.dl] : [];
  if (!d?.status || !dl.length) return ctx.reply(errFrame('ما لقيت محتوى تيك توك في هذا الرابط.', 'تيك'));
  const caption = `🎵 تيك توك${d.data.title ? ` — ${truncate(d.data.title, 60)}` : ''}${d.data.author?.nickname ? `\n👤 ${truncate(d.data.author.nickname, 40)}` : ''}`;
  const isImage = d.data.type === 'image';
  let ok = false;
  if (isImage) {
    for (const url of dl.slice(0, 10)) {
      if (await send(ctx, { image: { url }, caption: ok ? undefined : caption })) ok = true;
    }
  } else {
    ok = await send(ctx, { video: { url: dl[0] }, caption, mimetype: 'video/mp4' });
  }
  if (!ok) return ctx.reply(frame('🎵 تيك توك', ['ما قدرت أرسل الوسائط مباشرة، هذا الرابط:', dl[0]]));
  return null;
}

async function downloadInstagram(ctx, link) {
  const fetchImpl = ctx.fetchImpl || fetch;
  // 1.12.2: fetchInstagram يحوّل روابط /share/ المختصرة ويسأل المصادر بالتوازي مع كاش
  let out = null;
  try {
    out = await fetchInstagram(link, { fetchImpl, timeoutMs: 12000 });
  } catch {
    out = null;
  }
  const images = Array.isArray(out?.images) ? out.images.filter(Boolean).slice(0, 10) : [];
  if (!out || (!out.video && !images.length)) {
    return ctx.reply(errFrame('ما قدرت أطلع محتوى إنستغرام من هذا الرابط. جرّب رابطًا آخر أو بعد شوي.', 'انستا'));
  }
  const caption = `📸 إنستغرام${out.title ? ` — ${truncate(out.title, 40)}` : ''}`;
  if (out.video) {
    if (await send(ctx, { video: { url: out.video }, caption, mimetype: 'video/mp4' })) return null;
  }
  for (const url of images) {
    if (await send(ctx, { image: { url }, caption })) return null;
  }
  const fallbackUrl = out.video || images[0] || '';
  if (fallbackUrl) return ctx.reply(frame('📸 إنستغرام', ['ما قدرت أرسل الوسائط مباشرة، هذا الرابط:', fallbackUrl]));
  return ctx.reply(errFrame('ما قدرت أرسل وسائط إنستغرام. جرّب رابطًا آخر أو بعد شوي.', 'انستا'));
}

async function downloadMediafire(ctx, link) {
  const res = await fetchMediafireFile(link, ctx.fetchImpl || fetch).catch(() => ({ ok: false }));
  if (!res?.ok) return ctx.reply(errFrame('ما قدرت أطلع رابط التحميل من ميديا فاير.', 'ميديا فاير'));
  let fileName = 'mediafire-file';
  try {
    const p = new URL(res.url).pathname.split('/').filter(Boolean).pop();
    if (p) fileName = decodeURIComponent(p);
  } catch {}
  const ok = await send(ctx, { document: { url: res.url }, mimetype: 'application/octet-stream', fileName, caption: `🔥 ${truncate(fileName, 60)}` });
  if (!ok) return ctx.reply(frame('🔥 ميديا فاير', ['ما قدرت أرسل الملف مباشرة، هذا الرابط:', res.url]));
  return null;
}

async function downloadDrive(ctx, link) {
  const id = extractDriveId(link);
  if (!id) return ctx.reply('اكتب رابط ملف Google Drive صحيح.');
  const direct = `https://drive.google.com/uc?export=download&id=${id}`;
  const ok = await send(ctx, { document: { url: direct }, mimetype: 'application/octet-stream', fileName: `drive-${id}` });
  if (!ok) return ctx.reply(frame('📁 درايف', ['ما قدرت أرسل الملف مباشرة (يمكن كبير أو خاص).', DIVIDER, 'رابط التحميل:', direct]));
  return null;
}

async function downloadTweet(ctx, link) {
  if (!extractTweetId(link)) return ctx.reply(errFrame('هذا مو رابط تغريدة صحيح.', 'تويتر'));
  const res = await fetchTweetMedia(link, ctx.fetchImpl || fetch).catch(() => ({ ok: false }));
  if (!res?.ok) return ctx.reply(errFrame('ما قدرت أقرا التغريدة.', 'تويتر'));
  const { videos = [], photos = [] } = res;
  if (!videos.length && !photos.length) return ctx.reply(errFrame('هذه التغريدة ما فيها فيديو ولا صور.', 'تويتر'));
  let sent = 0;
  const caption = `🐦 تويتر${res.author ? ` — ${truncate(res.author, 40)}` : ''}`;
  for (const url of videos.slice(0, 3)) {
    if (await send(ctx, { video: { url }, mimetype: 'video/mp4', caption: sent === 0 ? caption : undefined })) sent += 1;
  }
  for (const url of photos.slice(0, 4)) {
    if (await send(ctx, { image: { url }, caption: sent === 0 ? caption : undefined })) sent += 1;
  }
  if (!sent) return ctx.reply(frame('🐦 تويتر', ['ما قدرت أرسل الوسائط مباشرة، هذه الروابط:', ...videos, ...photos].slice(0, 12)));
  return null;
}

export function detectPlatform(url) {
  const u = String(url || '').toLowerCase();
  if (/facebook\.com|fb\.watch|fb\.com|video\.fb\.com/.test(u)) return 'facebook';
  if (/pinterest\.[a-z.]+|pin\.it\//.test(u)) return 'pinterest';
  if (/youtube\.com|youtu\.be/.test(u)) return 'youtube';
  if (/tiktok\.com|douyin\.com/.test(u)) return 'tiktok';
  if (/instagram\.com|instagr\.am/.test(u)) return 'instagram';
  if (/snapchat\.com/.test(u)) return 'snapchat';
  if (/(?:twitter|x)\.com\//.test(u)) return 'twitter';
  if (/mediafire\.com/.test(u)) return 'mediafire';
  if (/drive\.google\.com/.test(u)) return 'drive';
  return null;
}

export async function fetchPinterestDownload(url, fetchImpl = fetch) {
  const r = await getJson(`${PIN_DL}?url=${encodeURIComponent(url)}`, fetchImpl, 30000);
  return r.ok ? parsePinterest(r.data) : null;
}

export async function fetchPinterestGallery(query, fetchImpl = fetch) {
  const r = await getJson(`${PIN_SEARCH}?q=${encodeURIComponent(query)}&limit=20`, fetchImpl, 30000);
  return r.ok ? parsePinterestSearch(r.data) : [];
}

export function detectImageMime(buf) {
  if (!buf || buf.length < 12) return '';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return '';
}

function runFfmpeg(args, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => {
      try { proc.kill('SIGKILL'); } catch {}
      reject(new Error('ffmpeg_timeout'));
    }, timeoutMs);
    proc.stderr.on('data', (d) => (stderr += d.toString()));
    proc.on('error', (e) => { clearTimeout(timer); reject(e); });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(true);
      else reject(new Error(stderr || `ffmpeg_${code}`));
    });
  });
}

/** نفس vectorinkEnhanceFromBuffer: webp من الـAPI ثم تحويله PNG إن توفّر ffmpeg */
export async function vectorinkEnhance(buffer, fetchImpl = fetch) {
  const out = { ok: false, buffer: null, mimetype: null };
  try {
    const res = await fetchImpl(VECTORINK, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: '*/*',
        origin: 'https://vectorink.io',
        referer: 'https://vectorink.io/',
        'user-agent': UA
      },
      body: JSON.stringify({ data: { image: buffer.toString('base64') } }),
      signal: timeoutSignal(120000)
    });
    if (!res?.ok) return out;
    const j = await res.json();
    if (typeof j?.result !== 'string') return out;
    const inner = JSON.parse(j.result);
    const b64 = inner?.image?.b64_json;
    if (typeof b64 !== 'string' || b64.length < 10) return out;
    const webp = Buffer.from(b64, 'base64');
    if (webp.length < 10) return out;
    const dir = path.join(os.tmpdir(), 'yuki-hd');
    await fsp.mkdir(dir, { recursive: true });
    const tag = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const inPath = path.join(dir, `in_${tag}.webp`);
    const outPath = path.join(dir, `out_${tag}.png`);
    await fsp.writeFile(inPath, webp);
    try {
      await runFfmpeg(['-y', '-i', inPath, '-frames:v', '1', outPath]);
      const png = await fsp.readFile(outPath);
      out.ok = true;
      out.buffer = png;
      out.mimetype = 'image/png';
      return out;
    } catch {
      out.ok = true;
      out.buffer = webp;
      out.mimetype = 'image/webp';
      return out;
    } finally {
      fsp.unlink(inPath).catch(() => {});
      fsp.unlink(outPath).catch(() => {});
    }
  } catch {
    return out;
  }
}

export async function githubCloneLookup(text, fetchImpl = fetch) {
  const raw = String(text || '').trim();
  const m = raw.match(/^(?:https:\/\/|git@)?github\.com[\/:]([^\/]+)\/([^\/]+?)(?:\.git)?$/i);
  if (m) {
    const [, user, repo] = m;
    const info = await getJson(`${GITHUB_API}/repos/${user}/${repo}`, fetchImpl);
    if (!info.ok) return { ok: false };
    let zipBuffer = null;
    let zipName = `${repo}-${user}.zip`;
    try {
      const zip = await fetchImpl(`${GITHUB_API}/repos/${user}/${repo}/zipball`, { headers: { 'user-agent': UA } });
      if (zip?.ok) {
        const cd = zip.headers?.get?.('content-disposition') || '';
        const nm = cd.match(/filename=(.*)/);
        if (nm?.[1]) zipName = nm[1].replace(/["']/g, '');
        const len = Number(zip.headers?.get?.('content-length') || 0);
        if (!len || len < 30 * 1024 * 1024) zipBuffer = Buffer.from(await zip.arrayBuffer());
      }
    } catch {}
    return { ok: true, repos: [info.data], zipBuffer, zipName };
  }
  const search = await getJson(`${GITHUB_API}/search/repositories?q=${encodeURIComponent(raw)}&per_page=3`, fetchImpl);
  const items = search.ok && Array.isArray(search.data?.items) ? search.data.items : [];
  if (!items.length) return { ok: false };
  return { ok: true, repos: items, zipBuffer: null, zipName: null };
}

// ---------- تحميل عام: nezuko all-download-media-v3 (يكتشف المنصة تلقائيًا) ----------
/** يستخرج وسائط رد all-download-media-v3 دفاعيًا (video/audio/medias/صور) */
export function parseAllMediaV3(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const flag = payload.success ?? payload.status ?? payload.ok;
  if (flag === false || flag === 'false' || flag === 0) return null;
  const medias = Array.isArray(payload.medias) ? payload.medias : [];
  const videos = [];
  const audios = [];
  const images = [];
  const push = (list, url) => {
    const u = String(url || '').trim();
    if (/^https?:\/\//i.test(u) && !list.includes(u)) list.push(u);
  };
  if (typeof payload.video === 'string') push(videos, payload.video);
  if (typeof payload.audio === 'string') push(audios, payload.audio);
  for (const m of medias) {
    if (!m) continue;
    const url = typeof m === 'string' ? m : m.url || m.download || m.download_url;
    if (!url) continue;
    const t = String((m && (m.type || m.kind || m.mimetype)) || '').toLowerCase();
    const ext = String((m && m.ext) || '').toLowerCase();
    const isImg = t === 'image' || t === 'photo' || /^image\//.test(t) || /^(?:jpe?g|png|webp|gif)$/.test(ext);
    const isAudio = t === 'audio' || /^audio\//.test(t) || /^(?:mp3|m4a|opus|ogg|aac|wav)$/.test(ext);
    if (isImg) push(images, url);
    else if (isAudio) push(audios, url);
    else push(videos, url);
  }
  for (const key of ['images', 'photos']) {
    const arr = payload[key];
    if (!Array.isArray(arr)) continue;
    for (const it of arr) {
      const u = typeof it === 'string' ? it : it?.url || it?.download || it?.download_url;
      if (u) push(images, u);
    }
  }
  if (!videos.length && !images.length && !audios.length) return null;
  // نفضّل الفيديو «مع الصوت» ثم mp4 ثم البقية
  const withAudio = medias.find((m) => m && typeof m === 'object' && /audio/i.test(String(m.label || '')) && !/no audio/i.test(String(m.label || '')));
  const mp4 = medias.find((m) => m && typeof m === 'object' && String(m.ext || '').toLowerCase() === 'mp4' && String(m.url || ''));
  const preferredVideo = (withAudio && withAudio.url) || (mp4 && mp4.url) || videos[0] || '';
  return {
    title: String(payload.title || payload.caption || '').trim().slice(0, 120),
    author: String(payload.author || '').trim().slice(0, 60),
    platform: String(payload.platform || '').trim(),
    video: preferredVideo || null,
    videos,
    audio: audios[0] || null,
    images: images.slice(0, 10)
  };
}

const ALL_MEDIA_CACHE = new Map();
const ALL_MEDIA_CACHE_TTL = 5 * 60 * 1000;
export function clearAllMediaCache() {
  ALL_MEDIA_CACHE.clear();
}

export async function fetchAllMediaV3(link, fetchImpl = fetch) {
  const key = String(link || '');
  const hit = ALL_MEDIA_CACHE.get(key);
  if (hit && Date.now() - hit.at < ALL_MEDIA_CACHE_TTL) return hit.value;
  const target = detectPlatform(key) === 'instagram'
    ? await resolveInstagramLink(key, { fetchImpl, timeoutMs: 8000 }).catch(() => key)
    : key;
  const res = await getJson(`${NEZUKO_ALL_API}?url=${encodeURIComponent(target)}`, fetchImpl, 20000);
  if (!res.ok) return null;
  const value = parseAllMediaV3(res.data);
  if (value) {
    ALL_MEDIA_CACHE.set(key, { at: Date.now(), value });
    while (ALL_MEDIA_CACHE.size > 100) ALL_MEDIA_CACHE.delete(ALL_MEDIA_CACHE.keys().next().value);
  }
  return value;
}

/**
 * يحمّل من أي رابط عبر مصدر nezuko العام (all-download-media-v3).
 * يرجع true إذا أرسل شيئًا، وإلا false (يرد برسالة خطأ فقط إن لم يكن quiet).
 */
export async function downloadAllMedia(ctx, link, { quiet = false } = {}) {
  const data = await fetchAllMediaV3(link, ctx.fetchImpl || fetch).catch(() => null);
  if (!data) {
    if (!quiet) await ctx.reply(errFrame('ما قدرت أحمّل من هذا الرابط. جرّب رابطًا آخر أو بعد شوي.', 'تحميل'));
    return false;
  }
  const title = data.title;
  const caption = `📥 تحميل${title ? ` — ${truncate(title, 70)}` : ''}`;
  let sent = 0;
  if (data.video) {
    if (await send(ctx, { video: { url: data.video }, caption, mimetype: 'video/mp4', fileName: 'download.mp4' })) sent += 1;
  }
  for (const url of (data.images || []).slice(0, 8)) {
    if (await send(ctx, { image: { url }, caption: sent === 0 ? caption : undefined })) sent += 1;
  }
  if (!sent && data.audio) {
    if (await send(ctx, { audio: { url: data.audio }, mimetype: 'audio/mpeg', fileName: 'audio.mp3', caption })) sent += 1;
  }
  if (sent) return true;
  const fallbackUrl = data.video || (data.images && data.images[0]) || data.audio || '';
  if (fallbackUrl) {
    await ctx.reply(frame('📥 تحميل', ['ما قدرت أرسل الوسائط مباشرة، هذا الرابط:', fallbackUrl]));
    return true;
  }
  if (quiet) return false;
  await ctx.reply(errFrame('ما لقيت وسائط في هذا الرابط.', 'تحميل'));
  return false;
}

// ---------- تطبيقات أندرويد: nezuko app-download + app-search ----------
export function parseAppDownload(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const flag = payload.success ?? payload.status ?? payload.ok;
  if (flag === false || flag === 'false' || flag === 0) return null;
  const parts = Array.isArray(payload.parts) ? payload.parts.filter((x) => x && x.url) : [];
  const url = payload.download_url || parts[0]?.url || payload.url || '';
  if (!url) return null;
  const sizeBytes = Number(payload.size_bytes) || Number(payload.total_size_bytes) || 0;
  return {
    packageName: String(payload.package || ''),
    name: String(payload.name || payload.package || 'تطبيق'),
    developer: String(payload.developer || ''),
    version: String(payload.version || ''),
    size: String(payload.size || payload.total_size || (sizeBytes ? `${Math.round(sizeBytes / 1024 / 1024)} MB` : '')),
    sizeBytes,
    md5: String(payload.md5 || parts[0]?.md5 || ''),
    url: String(url),
    parts,
    complete: payload.complete !== false
  };
}

export function appCardLines(app) {
  const lines = [];
  if (app.developer) lines.push(`👤 ${truncate(app.developer, 50)}`);
  if (app.version) lines.push(`🏷️ الإصدار: ${app.version}`);
  if (app.size) lines.push(`💾 الحجم: ${app.size}`);
  if (app.packageName) lines.push(`📦 ${app.packageName}`);
  if (app.md5) lines.push(`🔐 MD5: ${app.md5}`);
  lines.push(DIVIDER, '⬇️ رابط التحميل:', app.url);
  return lines;
}

async function fetchAppDownload(ctx, pkg) {
  const res = await getJson(`${NEZUKO_APP_API}?package=${encodeURIComponent(pkg)}`, ctx.fetchImpl || fetch, 45000);
  if (!res.ok) return null;
  return parseAppDownload(res.data);
}

async function sendApp(ctx, pkg) {
  const app = await fetchAppDownload(ctx, pkg);
  if (!app) return ctx.reply(errFrame('ما لقيت التطبيق أو ما له رابط تحميل. تأكد من اسم التطبيق أو المعرّف.', 'تطبيق'));
  // التطبيقات الصغيرة فقط تُرسل ملفًا مباشرًا (أكبر من ذلك يحتاج رابطًا)
  const MAX_DIRECT = 64 * 1024 * 1024;
  const caption = `📱 ${truncate(app.name, 60)}${app.version ? ` — ${app.version}` : ''}${app.size ? ` · ${app.size}` : ''}`;
  if (app.sizeBytes && app.sizeBytes <= MAX_DIRECT) {
    const ok = await send(ctx, {
      document: { url: app.url },
      mimetype: 'application/vnd.android.package-archive',
      fileName: `${app.packageName || 'app'}.apk`,
      caption
    });
    if (ok) return null;
  }
  const lines = appCardLines(app);
  if (typeof ctx.panel === 'function') return ctx.panel(`📱 ${truncate(app.name, 40)}`, lines);
  return ctx.reply(frame(`📱 ${truncate(app.name, 40)}`, lines));
}

async function searchApps(ctx, query) {
  const res = await getJson(`${NEZUKO_APP_SEARCH}?q=${encodeURIComponent(query)}&limit=6&lang=ar`, ctx.fetchImpl || fetch, 40000);
  const results = res.ok && Array.isArray(res.data?.results) ? res.data.results.filter((r) => r?.package) : [];
  if (!results.length) return ctx.reply(errFrame('ما لقيت تطبيقًا بهذا الاسم. جرّب اسمًا ثانيًا أو معرّف الحزمة مثل com.whatsapp.', 'تطبيق'));
  if (results.length === 1) return sendApp(ctx, results[0].package);
  const rows = results.slice(0, 10).map((r) => ({
    id: `app:pick:${r.package}`,
    title: truncate(r.name || r.package, 24),
    description: truncate([r.developer, r.size, r.rating ? `⭐ ${r.rating}` : null].filter(Boolean).join(' • '), 72)
  }));
  const lines = [`نتائج البحث عن: ${truncate(query, 40)}`, 'اختر التطبيق من القائمة:'];
  if (typeof ctx.replyList === 'function') {
    try {
      return await ctx.replyList({
        title: '📱 تطبيقات',
        body: frame('📱 بحث التطبيقات', lines),
        buttonText: 'النتائج',
        sections: [{ title: 'التطبيقات', rows }]
      });
    } catch {
      /* البديل النصي تحت */
    }
  }
  const fallbackLines = results.slice(0, 5).map((r, i) => `${i + 1}) ${r.name || r.package} — .تطبيق ${r.package}`);
  return ctx.reply(frame('📱 بحث التطبيقات', [...lines, DIVIDER, ...fallbackLines]));
}

// ---------- يوتيوب ميوزك: nezuko youtube-music-download (أغنية MP3) ----------
export function parseYtMusic(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const flag = payload.success ?? payload.status ?? payload.ok;
  if (flag === false || flag === 'false' || flag === 0) return null;
  const info = payload.info && typeof payload.info === 'object' ? payload.info : {};
  const audios = [];
  const addAudio = (obj) => {
    if (!obj || typeof obj !== 'object') return;
    const url = obj.download_url || obj.url || '';
    if (!/^https?:\/\//i.test(String(url)) || audios.some((x) => x.url === url)) return;
    audios.push({
      url: String(url),
      quality: String(obj.quality || ''),
      format: String(obj.format || 'mp3'),
      size: String(obj.size || ''),
      filename: String(obj.filename || '')
    });
  };
  if (Array.isArray(payload.audio)) for (const a of payload.audio) addAudio(a);
  else if (payload.audio) addAudio(payload.audio);
  if (payload.download) addAudio(payload.download);
  if (!audios.length && payload.stream && typeof payload.stream === 'object') {
    addAudio({ ...payload.download, ...payload.stream });
  }
  if (!audios.length) return null;
  return {
    videoId: String(info.video_id || ''),
    title: String(info.title || payload.title || 'أغنية').trim(),
    artist: String(info.artist || payload.artist || '').trim(),
    album: String(info.album || '').trim(),
    year: info.year || '',
    duration: String(info.duration || '').trim(),
    thumbnail: String(info.thumbnail || payload.thumbnail || ''),
    watchUrl: String(info.watch_url || info.music_url || ''),
    audios
  };
}

export function musicSongLines(song) {
  const lines = [];
  if (song.artist) lines.push(`👤 ${truncate(song.artist, 50)}`);
  if (song.album) lines.push(`💿 ${truncate(String(song.album) + (song.year ? ` (${song.year})` : ''), 60)}`);
  if (song.duration) lines.push(`⏱️ المدة: ${song.duration}`);
  const sizes = (song.audios || []).map((a) => `${a.quality || a.format || 'MP3'}${a.size ? ` · ${a.size}` : ''}`).filter(Boolean);
  if (sizes.length) lines.push(`💾 ${sizes.slice(0, 4).join(' / ')}`);
  lines.push(DIVIDER, 'اضغط على الجودة للتحميل ⬇️');
  return lines;
}

export function musicQualityButtons(song) {
  const id = song?.videoId || 'song';
  return (song?.audios || []).slice(0, 5).map((a, i) => ({
    id: `music:q:${id}:${i}`,
    text: truncate(`${a.quality || a.format || 'MP3'}${a.size ? ` · ${a.size}` : ''}`, 24)
  }));
}

async function fetchYtMusic(ctx, input) {
  const fetchImpl = ctx.fetchImpl || fetch;
  const raw = String(input || '').trim();
  if (!raw) return null;
  let id = extractYoutubeId(raw);
  let link = '';
  if (!id && isYoutubeUrl(raw)) link = raw;
  if (!id && !link) {
    const resolved = await resolveYoutube(raw, fetchImpl).catch(() => null);
    if (resolved) {
      link = resolved;
      id = extractYoutubeId(resolved);
    }
  }
  const param = link || id;
  if (!param) return null;
  const res = await getJson(`${NEZUKO_YT_MUSIC_API}?id=${encodeURIComponent(param)}`, fetchImpl, 45000);
  if (!res.ok) return null;
  return parseYtMusic(res.data);
}

async function sendYtMusicAudio(ctx, song, audio) {
  const caption = `🎵 ${truncate(song.title, 60)}${song.artist ? ` — ${truncate(song.artist, 40)}` : ''}${audio.quality ? `\n🎧 ${audio.quality}${audio.size ? ` · ${audio.size}` : ''}` : ''}`;
  const ok = await send(ctx, {
    audio: { url: audio.url },
    mimetype: 'audio/mpeg',
    fileName: audio.filename || `${(song.title || 'song').replace(/[\\/:*?"<>|]/g, '').slice(0, 60)}.mp3`,
    caption
  });
  if (ok) return null;
  return ctx.reply(frame('🎵 أغنية', ['ما قدرت أرسل الصوت مباشرة، هذا الرابط:', audio.url]));
}

async function handleYtMusic(ctx, input) {
  const song = await fetchYtMusic(ctx, input);
  if (!song) return ctx.reply(errFrame('ما لقيت الأغنية أو ما لها رابط تحميل. جرّب رابط يوتيوب أو اسم أوضح.', 'اغنيه'));
  const audios = song.audios.slice(0, 5);
  if (audios.length === 1) return sendYtMusicAudio(ctx, song, audios[0]);
  const title = `🎵 ${truncate(song.title, 40)}`;
  const lines = musicSongLines(song);
  const buttons = musicQualityButtons(song);
  if (typeof ctx.panel === 'function') return ctx.panel(title, lines, { buttons });
  return ctx.reply(frame(title, [...lines, ...buttons.map((b) => `⬇️ ${b.text}`)]));
}

async function playYtMusicQuality(ctx, videoId, index) {
  const song = await fetchYtMusic(ctx, videoId);
  const i = Number(index);
  const picked = song && Number.isInteger(i) ? song.audios[i] : null;
  if (!song || !picked) return ctx.reply(errFrame('انتهت صلاحية الاختيار. أرسل رابط الأغنية من جديد.', 'اغنيه'));
  return sendYtMusicAudio(ctx, song, picked);
}

// ---------- كتب: nezuko book-search + book-download (PDF/EPUB/TXT) ----------
// 1.12.3: بديل Open Library ثم Internet Archive عند فشل/فراغ بحث nezuko (1)
const OPENLIBRARY_SEARCH = 'https://openlibrary.org/search.json';
const ARCHIVE_SEARCH = 'https://archive.org/advancedsearch.php';
const ARCHIVE_FILES_API = 'https://archive.org/metadata';

/** معرّف كتاب Internet Archive داخل أزرار البوت: ia-<base64url> (آمن ضمن [\w-]) */
export function encodeArchiveId(identifier) {
  const id = String(identifier || '').trim();
  if (!id) return '';
  return `ia-${Buffer.from(id, 'utf8').toString('base64url')}`;
}

export function decodeArchiveId(id) {
  const s = String(id || '');
  if (!s.startsWith('ia-')) return '';
  try {
    const out = Buffer.from(s.slice(3), 'base64url').toString('utf8');
    return /^[\w.-]+$/.test(out) ? out : '';
  } catch {
    return '';
  }
}

/** يحوّل رد Open Library search.json إلى كتب البوت — فقط ما له نسخة على archive.org */
export function parseOpenLibraryBooks(payload) {
  const docs = Array.isArray(payload?.docs) ? payload.docs : [];
  const out = [];
  for (const d of docs) {
    if (!d || !d.title) continue;
    const ia = Array.isArray(d.ia) ? d.ia.find((x) => typeof x === 'string' && x) : '';
    if (!ia) continue;
    if (d.public_scan_b === false && d.ebook_access && d.ebook_access !== 'public') continue;
    const authors = Array.isArray(d.author_name) ? d.author_name.slice(0, 2).join('، ') : '';
    out.push({
      id: encodeArchiveId(ia),
      title: String(d.title),
      author: authors,
      first_publish_year: d.first_publish_year || '',
      source: 'openlibrary'
    });
  }
  return out.slice(0, 8);
}

export async function searchOpenLibrary(query, fetchImpl = fetch) {
  const qs = new URLSearchParams({
    q: String(query || '').trim(),
    limit: '10',
    fields: 'key,title,author_name,first_publish_year,ia,ebook_access,public_scan_b'
  });
  const res = await getJson(`${OPENLIBRARY_SEARCH}?${qs.toString()}`, fetchImpl, 20000);
  if (!res.ok) return [];
  return parseOpenLibraryBooks(res.data);
}

/** يحوّل رد Internet Archive advancedsearch إلى كتب البوت (يتجاهل الكتب المقيّدة) */
export function parseArchiveBooks(payload) {
  const docs = Array.isArray(payload?.response?.docs) ? payload.response.docs : [];
  const out = [];
  for (const d of docs) {
    const identifier = String(d?.identifier || '').trim();
    if (!identifier) continue;
    const restricted = d['access-restricted-item'];
    if (restricted === true || String(restricted).toLowerCase() === 'true') continue;
    const creator = Array.isArray(d.creator) ? d.creator.find(Boolean) : d.creator;
    out.push({
      id: encodeArchiveId(identifier),
      title: String(d.title || identifier),
      author: creator ? String(creator) : '',
      first_publish_year: d.year || '',
      downloads: Number(d.downloads) || 0,
      source: 'archive'
    });
  }
  return out.slice(0, 8);
}

export async function searchArchiveBooks(query, fetchImpl = fetch) {
  const qs = new URLSearchParams();
  qs.set('q', `${String(query || '').trim()} AND mediatype:texts`);
  for (const f of ['identifier', 'title', 'creator', 'year', 'downloads', 'access-restricted-item']) qs.append('fl[]', f);
  qs.append('sort[]', 'downloads desc');
  qs.set('rows', '10');
  qs.set('page', '1');
  qs.set('output', 'json');
  const res = await getJson(`${ARCHIVE_SEARCH}?${qs.toString()}`, fetchImpl, 20000);
  if (!res.ok) return [];
  return parseArchiveBooks(res.data);
}

/** رابط ملف الكتاب من archive.org لأحد المعرّفات (epub/pdf/txt) أو '' إن لم تتوفر الصيغة */
export async function archiveBookFileUrl(identifier, format, fetchImpl = fetch) {
  const id = String(identifier || '').trim();
  if (!id) return '';
  const res = await getJson(`${ARCHIVE_FILES_API}/${encodeURIComponent(id)}/files`, fetchImpl, 20000);
  const files = Array.isArray(res.data?.result) ? res.data.result : [];
  if (!files.length) return '';
  const byFormat = (name) => files.find((f) => String(f.format || '').toLowerCase() === name && f.name);
  let file = null;
  if (format === 'epub') file = byFormat('epub');
  else if (format === 'pdf') file = byFormat('text pdf') || files.find((f) => /\.pdf$/i.test(f.name || ''));
  else if (format === 'txt') file = byFormat('djvu txt') || files.find((f) => /_djvu\.txt$/i.test(f.name || ''));
  else if (format === 'html') file = byFormat('text html');
  else if (format === 'cover') file = files.find((f) => f.name === '__ia_thumb.jpg') || byFormat('item tile');
  if (!file?.name) return '';
  return `https://archive.org/download/${encodeURIComponent(id)}/${encodeURIComponent(file.name)}`;
}
const BOOK_CACHE = new Map();
const BOOK_CACHE_TTL = 30 * 60 * 1000;
function rememberBook(book) {
  if (!book?.id) return;
  const now = Date.now();
  for (const [k, v] of BOOK_CACHE) if (now - v.at > BOOK_CACHE_TTL) BOOK_CACHE.delete(k);
  BOOK_CACHE.set(String(book.id), { book, at: now });
  while (BOOK_CACHE.size > 200) BOOK_CACHE.delete(BOOK_CACHE.keys().next().value);
}
export function recallBook(id) {
  const entry = BOOK_CACHE.get(String(id));
  if (!entry) return null;
  if (Date.now() - entry.at > BOOK_CACHE_TTL) {
    BOOK_CACHE.delete(String(id));
    return null;
  }
  return entry.book;
}
export function clearBookCache() {
  BOOK_CACHE.clear();
}

export function bookFormatButtons(id) {
  return [
    { id: `book:${id}:epub`, text: '📖 EPUB' },
    { id: `book:${id}:pdf`, text: '📄 PDF' },
    { id: `book:${id}:txt`, text: '📝 TXT' }
  ];
}

export function bookCardLines(book) {
  const lines = [];
  const author = Array.isArray(book.authors) ? book.authors.join('، ') : book.author || '';
  if (author) lines.push(`✍️ ${truncate(author, 60)}`);
  const year = book.first_publish_year || book.year;
  if (year) lines.push(`📅 ${year}`);
  if (book.downloads) lines.push(`📥 ${book.downloads} تحميل`);
  lines.push(DIVIDER, 'اختر صيغة التحميل ⬇️');
  return lines;
}

async function showBookCard(ctx, bookOrId) {
  let book = bookOrId && typeof bookOrId === 'object' ? bookOrId : recallBook(bookOrId);
  if (!book) book = { id: String(bookOrId || '') };
  const id = String(book.id || '');
  if (!id) return ctx.reply(errFrame('ما لقيت الكتاب.', 'كتاب'));
  rememberBook({ ...recallBook(id), ...book });
  const title = `📚 ${truncate(book.title || `كتاب ${id}`, 40)}`;
  const lines = bookCardLines(book);
  const buttons = bookFormatButtons(id);
  if (typeof ctx.panel === 'function') return ctx.panel(title, lines, { buttons });
  return ctx.reply(frame(title, [...lines, ...buttons.map((b) => `⬇️ ${b.text}`)]));
}

export async function searchBooks(ctx, query) {
  const fetchImpl = ctx.fetchImpl || fetch;
  const res = await getJson(`${NEZUKO_BOOK_SEARCH}?q=${encodeURIComponent(query)}&limit=8`, fetchImpl, 30000);
  let results = res.ok && Array.isArray(res.data?.results) ? res.data.results.filter((r) => r?.id) : [];
  // 1.12.3: بحث nezuko يفشل مع الاستعلامات العربية → Open Library ثم Internet Archive
  if (!results.length) results = await searchOpenLibrary(query, fetchImpl).catch(() => []);
  if (!results.length) results = await searchArchiveBooks(query, fetchImpl).catch(() => []);
  if (!results.length) return ctx.reply(errFrame('ما لقيت كتابًا بهذا الاسم. جرّب اسمًا أو مؤلفًا آخر.', 'كتاب'));
  results.forEach((r) => rememberBook(r));
  if (results.length === 1) return showBookCard(ctx, results[0]);
  const rows = results.slice(0, 10).map((r) => ({
    id: `book:pick:${r.id}`,
    title: truncate(r.title || 'كتاب', 24),
    description: truncate([r.author, r.first_publish_year].filter(Boolean).join(' • '), 72)
  }));
  const lines = [`نتائج البحث عن: ${truncate(query, 40)}`, 'اختر الكتاب من القائمة:'];
  if (typeof ctx.replyList === 'function') {
    try {
      return await ctx.replyList({
        title: '📚 كتب',
        body: frame('📚 بحث الكتب', lines),
        buttonText: 'النتائج',
        sections: [{ title: 'الكتب', rows }]
      });
    } catch {
      /* البديل النصي تحت */
    }
  }
  const fallbackLines = results.slice(0, 5).map((r, i) => `${i + 1}) ${r.title || 'كتاب'}${r.author ? ` — ${r.author}` : ''} — .كتاب ${r.id}`);
  return ctx.reply(frame('📚 بحث الكتب', [...lines, DIVIDER, ...fallbackLines]));
}

const BOOK_FORMATS = {
  epub: { mimetype: 'application/epub+zip', ext: 'epub', label: 'EPUB' },
  pdf: { mimetype: 'application/pdf', ext: 'pdf', label: 'PDF' },
  txt: { mimetype: 'text/plain', ext: 'txt', label: 'TXT' },
  html: { mimetype: 'text/html', ext: 'html', label: 'HTML' },
  cover: { mimetype: 'image/jpeg', ext: 'jpg', label: 'غلاف' }
};

export async function downloadBookFormat(ctx, id, format) {
  const spec = BOOK_FORMATS[format];
  if (!spec) return ctx.reply('الصيغة غير مدعومة. الصيغ: epub، pdf، txt.');
  const fetchImpl = ctx.fetchImpl || fetch;
  const book = recallBook(id);
  const archiveId = decodeArchiveId(id);
  let url = '';
  if (archiveId) {
    // 1.12.3: كتب Open Library / Internet Archive — الرابط يُبنى من قائمة ملفات الكتاب
    url = await archiveBookFileUrl(archiveId, format, fetchImpl).catch(() => '');
    if (!url) return ctx.reply(errFrame(`صيغة ${spec.label} غير متاحة لهذا الكتاب — جرّب صيغة ثانية.`, 'كتاب'));
  } else {
    url = `${NEZUKO_BOOK_API}?id=${encodeURIComponent(id)}&format=${format}`;
  }
  const caption = `📚 ${book?.title ? `${truncate(book.title, 60)} — ` : ''}${spec.label}`;
  let ok = false;
  if (format === 'cover') {
    ok = await send(ctx, { image: { url }, caption });
  } else {
    ok = await send(ctx, {
      document: { url },
      mimetype: spec.mimetype,
      fileName: `book-${id}.${spec.ext}`,
      caption
    });
  }
  if (ok) return null;
  return ctx.reply(frame('📚 كتاب', ['ما قدرت أرسل الملف مباشرة، هذا رابط التحميل:', url]));
}

// ---------- تحسين الصور: nezuko image-upscale (POST multipart) ----------
/** يستخرج رابط الصورة المحسّنة من رد image-upscale بأي شكل شائع */
export function parseUpscaleResult(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const flag = payload.success ?? payload.status ?? payload.ok;
  if (flag === false || flag === 'false' || flag === 0) return null;
  const urls = [];
  const walk = (node, key = '', depth = 0) => {
    if (node == null || depth > 6 || urls.length >= 4) return;
    if (typeof node === 'string') {
      const str = node.trim();
      if (!/^https?:\/\//i.test(str)) return;
      if (/(?:thumb|thumbnail|avatar|profile)/.test(key.toLowerCase())) return;
      if (!urls.includes(str)) urls.push(str);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, key, depth + 1);
      return;
    }
    if (typeof node === 'object') {
      const keys = ['url', 'image_url', 'image', 'result_url', 'result', 'download_url', 'link'];
      const used = new Set();
      for (const k of keys) {
        const v = node[k];
        if (typeof v === 'string' && /^https?:\/\//i.test(v)) {
          walk(v, k, depth + 1);
          used.add(k);
        }
      }
      for (const [ek, ev] of Object.entries(node)) {
        if (used.has(ek)) continue;
        walk(ev, ek, depth + 1);
      }
    }
  };
  walk(payload);
  if (!urls.length) return null;
  return {
    url: urls[0],
    width: payload.width || payload.result?.width || null,
    height: payload.height || payload.result?.height || null
  };
}

/** يرفع صورة (Buffer) إلى image-upscale ويعيد { url } أو null */
export async function upscaleImageWithNezuko(buffer, { mimetype = 'image/jpeg', multiplier = 2, fetchImpl = fetch } = {}) {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length < 10) return null;
  const mult = Number(multiplier) === 4 ? 4 : 2;
  try {
    const form = new FormData();
    const type = /^image\/(?:png|webp|jpe?g)$/i.test(String(mimetype)) ? String(mimetype) : 'image/jpeg';
    form.append('file', new Blob([buffer], { type }), type === 'image/png' ? 'image.png' : type === 'image/webp' ? 'image.webp' : 'image.jpg');
    form.append('multiplier', String(mult));
    const res = await fetchImpl(NEZUKO_UPSCALE_API, { method: 'POST', body: form, signal: timeoutSignal(120000) });
    if (!res?.ok) return null;
    let data = null;
    try {
      data = await res.json();
    } catch {
      return null;
    }
    return parseUpscaleResult(data);
  } catch {
    return null;
  }
}

export const animeReactions = {
  حضن: ['hug', 'حضن', 'حضن نفسه'],
  بوسه: ['kiss', 'باس', 'باس نفسه'],
  كف: ['slap', 'كفّ', 'كفّ نفسه'],
  ضحك: ['laugh', 'ضحك على', 'ضحك'],
  بكا: ['cry', 'بكى بسبب', 'بكى'],
  صراخ: ['scream', 'صرخ في وجه', 'صرخ'],
  رقص: ['dance', 'رقص مع', 'رقص'],
  سلام: ['wave', 'سلّم على', 'سلّم على نفسه'],
  غمزه: ['wink', 'غمز لـ', 'غمز لنفسه'],
  غضب: ['angry', 'غضب من', 'غضب'],
  خجل: ['shy', 'استحى من', 'استحى'],
  نوم: ['sleep', 'نام مع', 'نام'],
  تفكير: ['think', 'فكّر في', 'فكّر'],
  حب: ['love', 'يحب', 'يحب نفسه']
};

export const yuki11026Commands = [
  {
    id: 'facebook',
    name: 'فيس',
    aliases: ['فيسبوك', 'فيس_بوك', 'facebook', 'fb'],
    category: 'tools',
    description: 'تحميل فيديو فيسبوك (طريقة YukiBot-MD: قراءة صفحة الريل/الفيديو بلا مفتاح)',
    usage: '.فيس <رابط>',
    async run(ctx) {
      const link = pickLink(ctx.rest) || String(ctx.rest || '').trim().split(/\s+/)[0] || '';
      if (!link) return ctx.reply('اكتب رابط فيسبوك بعد الأمر. مثال: .فيس https://fb.watch/xxxx');
      if (!/facebook\.com|fb\.watch|video\.fb\.com/i.test(link)) return ctx.reply('الرابط ما يبدو رابط فيسبوك صحيح.');
      await typing(ctx);
      return downloadFacebook(ctx, link);
    }
  },
  {
    id: 'allMedia',
    name: 'حمل',
    aliases: ['تحميل_عام', 'تنزيل_عام', 'alldl', 'alldownload', 'all_download', 'allmedia', 'universal'],
    category: 'tools',
    description: 'تحميل عام من أي رابط مع اكتشاف المنصة تلقائيًا (nezuko all-download-media-v3)',
    usage: '.حمل <رابط>',
    async run(ctx) {
      const link = pickLink(ctx.rest) || '';
      if (!link) return ctx.reply('اكتب رابطًا بعد الأمر. مثال: .حمل https://vt.tiktok.com/xxxx');
      await typing(ctx);
      await downloadAllMedia(ctx, link);
      return null;
    }
  },
  {
    id: 'appDownload',
    name: 'تطبيق',
    aliases: ['apk', 'تطبيقات', 'ابلكيشن', 'app', 'appdownload'],
    category: 'tools',
    description: 'تحميل تطبيق أندرويد APK بالاسم أو معرّف الحزمة أو رابط جوجل بلاي (nezuko app-download)',
    usage: '.تطبيق <اسم|com.package|رابط المتجر>',
    async run(ctx) {
      const raw = String(ctx.rest || '').trim();
      const args = raw.split(/\s+/).filter(Boolean);
      const first = normalizeArabic(args[0] || '');
      // زر اختيار تطبيق من نتائج البحث (app:pick:<package>)
      if (first === 'pick' && args[1]) {
        await typing(ctx);
        return sendApp(ctx, args[1]);
      }
      if (!raw) return ctx.reply('اكتب اسم التطبيق أو معرّف الحزمة أو رابط جوجل بلاي. مثال: .تطبيق واتساب');
      await typing(ctx);
      const link = pickLink(raw) || '';
      if (link && /play\.google\.com/i.test(link)) return sendApp(ctx, link);
      if (/^[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+$/i.test(raw)) return sendApp(ctx, raw);
      return searchApps(ctx, raw);
    }
  },
  {
    id: 'ytMusic',
    name: 'اغنيه',
    aliases: ['اغنية', 'يوتيوب_اغاني', 'اغاني', 'music', 'ytmusic', 'yt_music', 'song'],
    category: 'tools',
    description: 'تحميل أغنية من يوتيوب ميوزك بصيغة MP3 بالرابط أو الاسم، مع أزرار اختيار الجودة (nezuko youtube-music-download)',
    usage: '.اغنيه <رابط يوتيوب|اسم الأغنية>',
    async run(ctx) {
      const raw = String(ctx.rest || '').trim();
      const args = raw.split(/\s+/).filter(Boolean);
      const first = normalizeArabic(args[0] || '');
      // زر الجودة (music:q:<videoId>:<index> → «q <videoId> <index>»)
      if (first === 'q' && args[1] && args[2] !== undefined) {
        await typing(ctx);
        return playYtMusicQuality(ctx, args[1], args[2]);
      }
      if (!raw) return ctx.reply('اكتب رابط يوتيوب أو اسم الأغنية. مثال: .اغنيه https://youtu.be/xxxx');
      await typing(ctx);
      return handleYtMusic(ctx, raw);
    }
  },
  {
    id: 'bookDownload',
    name: 'كتاب',
    aliases: ['كتب', 'بحث_كتب', 'بحث كتب', 'books', 'book'],
    category: 'tools',
    description: 'بحث عن كتاب وتحميله PDF أو EPUB أو TXT (nezuko book-search + book-download)',
    usage: '.كتاب <اسم الكتاب أو المؤلف>',
    async run(ctx) {
      const raw = String(ctx.rest || '').trim();
      const args = raw.split(/\s+/).filter(Boolean);
      const first = normalizeArabic(args[0] || '');
      // زر اختيار كتاب من النتائج (book:pick:<id>) → «pick <id>»
      if (first === 'pick' && args[1]) {
        await typing(ctx);
        return showBookCard(ctx, args[1]);
      }
      // زر صيغة (book:<id>:<format>) → «<id> <format>»
      if (args[1] && BOOK_FORMATS[String(args[1]).toLowerCase()] && /^[\w-]+$/.test(args[0])) {
        await typing(ctx);
        return downloadBookFormat(ctx, args[0], String(args[1]).toLowerCase());
      }
      if (!raw) return ctx.reply('اكتب اسم الكتاب أو المؤلف. مثال: .كتاب sherlock holmes');
      await typing(ctx);
      if (/^\d+$/.test(raw)) return showBookCard(ctx, raw);
      return searchBooks(ctx, raw);
    }
  },
  {
    id: 'imageUpscale',
    name: 'تحسين',
    aliases: ['upscale', 'رفع_جوده', 'تحسين_جوده'],
    category: 'tools',
    description: 'تحسين جودة صورة ورفع دقتها (رد على صورة أو أرسلها مع الأمر) عبر nezuko image-upscale — يخرج .تحسين 4 لمضاعفة 4x',
    usage: '.تحسين (رد على صورة أو صورة مع الأمر) | .تحسين 4',
    async run(ctx) {
      const quotedImage = ctx.quoted?.imageMessage;
      const ownImage = ctx.msg?.message?.imageMessage;
      if (!quotedImage && !ownImage) return ctx.reply('ردّ على صورة واكتب .تحسين، أو أرسل صورة مع الأمر .تحسين');
      const rawArg = normalizeArabic(String(ctx.args?.[0] || ctx.rest || '').trim());
      const multiplier = rawArg === '4' || rawArg === '4x' ? 4 : 2;
      await typing(ctx);
      const media = await ctx.downloadMedia(quotedImage ? 'quoted' : 'message').catch(() => null);
      const buffer = media?.buffer;
      if (!buffer || !Buffer.isBuffer(buffer) || buffer.length < 10) {
        return ctx.reply(errFrame('ما قدرت أنزّل الصورة.', 'تحسين'));
      }
      const mime = String(media?.mimetype || detectImageMime(buffer) || 'image/jpeg').toLowerCase();
      if (!/^image\/(?:jpe?g|png|webp)$/i.test(mime)) {
        return ctx.reply(errFrame('الصيغة غير مدعومة. استخدم JPG أو PNG أو WebP.', 'تحسين'));
      }
      const out = await upscaleImageWithNezuko(buffer, { mimetype: mime, multiplier, fetchImpl: ctx.fetchImpl || fetch });
      if (!out?.url) return ctx.reply(errFrame('ما قدرت أحسّن الصورة، جرّب بعد شوي.', 'تحسين'));
      const ok = await send(ctx, { image: { url: out.url }, caption: `✨ صورة محسّنة (${multiplier}x)` });
      if (ok) return null;
      return ctx.reply(frame('✨ تحسين', ['ما قدرت أرسل الصورة مباشرة، هذا الرابط:', out.url]));
    }
  },
  {
    id: 'pinterest',
    name: 'بين',
    aliases: ['بينترست', 'بنترست', 'بينتر', 'بين_ترست', 'pinterest', 'pin'],
    category: 'tools',
    description: 'تحميل صورة/فيديو بينترست أو البحث عنها (nezuko أولًا ثم fare.ink) مع قائمة اختيار',
    usage: '.بين <رابط|كلمة بحث>',
    async run(ctx) {
      const text = String(ctx.rest || '').trim();
      const args = text.split(/\s+/).filter(Boolean);
      const first = normalizeArabic(args[0] || '');
      // اختيار من قائمة النتائج (زر pin:pick:<index> أو .بين <رقم>)
      if (first === 'pick' && args[1] !== undefined) return sendPinterestPick(ctx, args[1]);
      if (/^\d+$/.test(String(args[0] || '')) && getPinPick(ctx, args[0])) return sendPinterestPick(ctx, args[0]);
      if (!text) return ctx.reply('اكتب رابط بينترست أو كلمة بحث. مثال: .بين قهوة');
      await typing(ctx);
      const link = pickLink(text) || (/pinterest\.[a-z.]+|pin\.it/i.test(text) ? text.split(/\s+/)[0] : '');
      if (link && /pinterest\.[a-z.]+|pin\.it/i.test(link)) {
        return downloadPinterest(ctx, link);
      }
      const list = await fetchPinterestGallery(text, ctx.fetchImpl || fetch);
      const items = pinterestSearchItems(list);
      if (!items.length) return ctx.reply(`ما لقيت نتائج لـ *${truncate(text, 40)}* في بينترست.`);
      if (items.length === 1) return sendPinterestItem(ctx, items[0]);
      setPinCache(ctx, items);
      return showPinterestPickList(ctx, items);
    }
  },
  {
    id: 'snapchat',
    name: 'سناب',
    aliases: ['سنابشات', 'سناب_شات', 'snapchat', 'snap'],
    category: 'tools',
    description: 'تحميل فيديو سناب شات (Spotlight/ستوري) بلا علامة مائية (nezuko snapchat)',
    usage: '.سناب <رابط>',
    async run(ctx) {
      const link = pickLink(ctx.rest) || String(ctx.rest || '').trim().split(/\s+/)[0] || '';
      if (!link) return ctx.reply('اكتب رابط سناب بعد الأمر. مثال: .سناب https://t.snapchat.com/xxxx');
      if (!/snapchat\.com|snap\.com|t\.snapchat\.com/i.test(link)) return ctx.reply('الرابط ما يبدو رابط سناب شات صحيح.');
      await typing(ctx);
      return downloadSnapchat(ctx, link);
    }
  },
  {
    id: 'movie',
    name: 'فيلم',
    aliases: ['افلام', 'فلم', 'film', 'movie', 'movies'],
    category: 'tools',
    description: 'تحميل فيلم بجوداته: أرسل رابط صفحة الفيلم أو رقمه أو اسمه، ثم اختر الجودة من الأزرار (nezuko movies-download)',
    usage: '.فيلم <رابط|اسم|رقم>',
    async run(ctx) {
      const raw = String(ctx.rest || '').trim();
      const args = raw.split(/\s+/).filter(Boolean);
      const first = normalizeArabic(args[0] || '');
      // أزرار: فيلم q <id> <quality> (اختيار جودة) أو فيلم s <id> (اختيار نتيجة بحث)
      if (first === 'q' && args[1]) {
        await typing(ctx);
        return downloadMovieQuality(ctx, args[1], args[2] || '');
      }
      if (first === 's' && args[1]) {
        await typing(ctx);
        return showMovieCard(ctx, args[1]);
      }
      if (!raw) return ctx.reply('اكتب رابط صفحة الفيلم أو رقمه أو اسمه. مثال: .فيلم inception');
      await typing(ctx);
      if (/^https?:\/\//i.test(raw)) return showMovieCard(ctx, pickLink(raw) || raw);
      if (/^\d+$/.test(raw)) return showMovieCard(ctx, raw);
      return searchMovies(ctx, raw);
    }
  },
  {
    id: 'youtube',
    name: 'يوتيوب',
    aliases: ['يتيوب', 'yt', 'youtube', 'صوت_يوتيوب', 'ytmp3', 'mp3', 'فيديو_يوتيوب', 'ytmp4', 'mp4', 'play'],
    category: 'tools',
    description: 'تحميل صوت أو فيديو يوتيوب بالرابط أو بالبحث (طريقة YukiBot-MD: lempi.lat)',
    usage: '.يوتيوب <رابط|اسم> | .يوتيوب صوت <رابط|اسم>',
    async run(ctx) {
      const raw = String(ctx.rest || '').trim();
      if (!raw) return ctx.reply('اكتب رابط يوتيوب أو اسم الأغنية بعد الأمر. مثال: .يوتيوب صوت https://youtu.be/xxxx');
      const tokens = raw.split(/\s+/).filter(Boolean);
      const first = normalizeArabic(tokens[0] || '');
      const audioWords = ['صوت', 'اغنيه', 'اغنية', 'audio', 'mp3', 'ytmp3'];
      const videoWords = ['فيديو', 'video', 'mp4', 'ytmp4'];
      let mode = audioWords.includes(normalizeArabic(ctx.name || '')) ? 'audio' : 'video';
      if (audioWords.includes(first)) {
        mode = 'audio';
        tokens.shift();
      } else if (videoWords.includes(first)) {
        mode = 'video';
        tokens.shift();
      }
      const input = tokens.join(' ').trim();
      if (!input) return ctx.reply('اكتب رابط يوتيوب أو اسم الأغنية بعد الأمر.');
      await typing(ctx);
      return downloadYoutube(ctx, input, mode);
    }
  },
  {
    id: 'download',
    name: 'تحميل',
    aliases: ['نزل', 'dl', 'download'],
    category: 'tools',
    description: 'تحميل عام من أي رابط — yt-dlp أولًا (يوتيوب، تيك توك، إنستغرام، فيسبوك، X، سناب شات، بينترست...) ثم المصادر القديمة',
    usage: '.تحميل <رابط> | .تحميل صوت <رابط يوتيوب>',
    async run(ctx) {
      const raw = String(ctx.rest || '').trim();
      // 1.12.2: يقبل الرابط في نص الأمر أو في رسالة مردود عليها
      const link = pickLink(raw) || pickLink(quotedText(ctx));
      if (!link) {
        if (!raw) return ctx.reply('اكتب رابطًا بعد الأمر. مثال: .تحميل https://fb.watch/xxxx');
        return ctx.reply('اكتب رابطًا صحيحًا بعد الأمر. مثال: .تحميل https://vt.tiktok.com/xxxx');
      }
      const platform = detectPlatform(link);
      const first = normalizeArabic((raw.split(/\s+/).filter(Boolean)[0]) || '');
      const mode = ['صوت', 'اغنيه', 'اغنية', 'audio', 'mp3'].includes(first) ? 'audio' : 'video';
      typing(ctx);
      // 1.13.1: yt-dlp أولًا لأي رابط (يوتيوب، تيك توك، إنستغرام، فيسبوك، X، سناب شات، بينترست...)
      if (platform !== 'mediafire' && platform !== 'drive') {
        const viaYtDlp = await tryYtDlpDownload(ctx, { link, audio: mode === 'audio' });
        if (viaYtDlp.sent || viaYtDlp.handled) return null;
      }
      // منصّة غير مدرجة → مصدر nezuko العام (all-download-media-v3 يكتشف المنصة تلقائيًا)
      if (!platform) {
        if (await downloadAllMedia(ctx, link)) return null;
        return ctx.reply('الروابط المدعومة: يوتيوب، تيك توك، إنستغرام، فيسبوك، تويتر/X، سناب شات، بينترست، ميديا فاير، درايف.');
      }
      let out;
      if (platform === 'facebook') out = await downloadFacebook(ctx, link);
      else if (platform === 'pinterest') out = await downloadPinterest(ctx, link);
      else if (platform === 'youtube') out = await downloadYoutube(ctx, link, mode);
      else if (platform === 'tiktok') out = await downloadTiktok(ctx, link);
      else if (platform === 'instagram') out = await downloadInstagram(ctx, link);
      else if (platform === 'snapchat') out = await downloadSnapchat(ctx, link);
      else if (platform === 'twitter') out = await downloadTweet(ctx, link);
      else if (platform === 'mediafire') out = await downloadMediafire(ctx, link);
      else if (platform === 'drive') out = await downloadDrive(ctx, link);
      // نجح المسار الخاص (null = أُرسلت الوسائط)
      if (out === null) return null;
      // فشل المسار الخاص → احتياطي: مصدر nezuko العام
      if (await downloadAllMedia(ctx, link, { quiet: true })) return null;
      return out ?? ctx.reply(errFrame('تعذّر التعامل مع هذا الرابط.', 'تحميل'));
    }
  },
  {
    id: 'waifu',
    name: 'وايفو',
    aliases: ['waifu', 'neko', 'نيكو'],
    category: 'stickers',
    description: 'صورة وايفو/نيكو عشوائية (طريقة YukiBot-MD: nekos.best)',
    usage: '.وايفو | .نيكو',
    async run(ctx) {
      const key = normalizeArabic(ctx.name || '') === 'neko' ? 'neko' : 'waifu';
      await react(ctx, '🕒');
      const r = await getJson(`${NEKOS}${key}`, ctx.fetchImpl || fetch);
      const url = r.ok ? r.data?.results?.[0]?.url : null;
      if (!url) {
        await react(ctx, '✖️');
        return ctx.reply(errFrame('ما قدرت أجيب صورة الآن، جرّب بعد شوي.', 'وايفو'));
      }
      const ok = await send(ctx, { image: { url }, caption: `✿ ${key === 'neko' ? 'نيكو' : 'وايفو'} عشوائية` });
      await react(ctx, ok ? '✔️' : '✖️');
      if (!ok) return ctx.reply(errFrame('ما قدرت أرسل الصورة.', 'وايفو'));
      return null;
    }
  },
  {
    id: 'hdImage',
    name: 'اتشدي',
    aliases: ['hd', 'enhance', 'remini', 'تكبير_صوره', 'تحسين_صوره'],
    category: 'tools',
    description: 'تحسين جودة صورة (طريقة YukiBot-MD: VectorInk)',
    usage: '.اتشدي (رد على صورة)',
    async run(ctx) {
      const quotedImage = ctx.quoted?.imageMessage;
      const ownImage = ctx.msg?.message?.imageMessage;
      if (!quotedImage && !ownImage) return ctx.reply('ردّ على صورة واكتب .اتشدي عشان أحسّن جودتها.');
      await react(ctx, '🕒');
      const media = await ctx.downloadMedia(quotedImage ? 'quoted' : 'message').catch(() => null);
      const buffer = media?.buffer;
      if (!buffer || !Buffer.isBuffer(buffer) || buffer.length < 10) {
        await react(ctx, '✖️');
        return ctx.reply(errFrame('ما قدرت أنزّل الصورة.', 'اتشدي'));
      }
      const mime = detectImageMime(buffer) || String(media?.mimetype || '').toLowerCase();
      if (!/^image\/(jpe?g|png|webp)$/i.test(mime)) {
        await react(ctx, '✖️');
        return ctx.reply(errFrame('الصيغة غير مدعومة. استخدم JPG أو PNG أو WebP.', 'اتشدي'));
      }
      const result = await vectorinkEnhance(buffer, ctx.fetchImpl || fetch);
      if (!result.ok || !result.buffer) {
        await react(ctx, '✖️');
        return ctx.reply(errFrame('ما قدرت أحسّن الصورة، جرّب بعد شوي.', 'اتشدي'));
      }
      await ctx.sendImage(result.buffer, '✨ صورة محسّنة', result.mimetype || 'image/png');
      await react(ctx, '✔️');
      return null;
    }
  },
  {
    id: 'gitclone',
    name: 'جيت_كلون',
    aliases: ['gitclone', 'git', 'كلون_مستودع'],
    category: 'tools',
    description: 'جلب مستودع GitHub كملف ZIP مع معلوماته (طريقة YukiBot-MD)',
    usage: '.جيت_كلون https://github.com/user/repo | .جيت_كلون كلمات بحث',
    async run(ctx) {
      const text = String(ctx.rest || '').trim();
      if (!text) return ctx.reply('اكتب رابط مستودع GitHub أو كلمات بحث. مثال: .جيت_كلون https://github.com/haiderbyte/dazai-api');
      await react(ctx, '🕒');
      const result = await githubCloneLookup(text, ctx.fetchImpl || fetch);
      if (!result.ok) {
        await react(ctx, '✖️');
        return ctx.reply(errFrame('ما قدرت أجيب المستودع. تأكد من الرابط أو كلمات البحث.', 'جيت_كلون'));
      }
      const lines = result.repos.map((repo, i) => [
        `✩ ${i + 1}) ${repo.full_name || repo.name}`,
        `✩ المالك: ${repo.owner?.login || '—'}`,
        `✩ ⭐ ${repo.stargazers_count ?? 0} | 🍴 ${repo.forks ?? 0}`,
        repo.description ? `✩ ${truncate(repo.description, 90)}` : null
      ].filter(Boolean).join('\n')).join(`\n${DIVIDER}\n`);
      await ctx.reply(frame('🐙 GitHub', [lines || 'لا نتائج'], { raw: true }));
      if (result.zipBuffer) {
        await send(ctx, { document: result.zipBuffer, mimetype: 'application/zip', fileName: result.zipName || 'repo.zip', caption: '📦 مستودع GitHub' });
      }
      await react(ctx, '✔️');
      return null;
    }
  },
  {
    id: 'animeReaction',
    name: 'تفاعل_انمي',
    aliases: ['انمي_تفاعل', 'anime_reaction', 'reaction'],
    category: 'stickers',
    description: 'تفاعلات أنمي متحركة (حضن، بوسه، كف...) بطريقة YukiBot-MD',
    usage: '.تفاعل_انمي حضن (أو رد على عضو)',
    async run(ctx) {
      const key = normalizeArabic(ctx.args?.[0] || '');
      const entry = animeReactions[key];
      if (!entry) {
        return ctx.reply(`اختر تفاعلًا: ${Object.keys(animeReactions).join('، ')}`);
      }
      const [inter, withText, selfText] = entry;
      const who = ctx.mentions?.[0] || ctx.quotedSender || ctx.sender;
      const nameOf = (j) => (ctx.memberName ? ctx.memberName(j) : String(j).split('@')[0]);
      const from = nameOf(ctx.sender);
      const caption = who !== ctx.sender ? `${from} ${withText} ${nameOf(who)}` : `${from} ${selfText}`;
      await react(ctx, '🕒');
      const r = await getJson(`${YUKI_API}/sfw/interaction?inter=${encodeURIComponent(inter)}&key=${encodeURIComponent(YUKI_KEY)}`, ctx.fetchImpl || fetch);
      const url = r.ok ? (r.data?.result || r.data?.url || r.data?.data) : null;
      if (!url) {
        await react(ctx, '✖️');
        return ctx.reply(errFrame('ما قدرت أجيب التفاعل الآن، جرّب بعد شوي.', 'تفاعل_انمي'));
      }
      const ok = await send(ctx, { video: { url }, gifPlayback: true, caption, mentions: [who, ctx.sender] });
      await react(ctx, ok ? '✔️' : '✖️');
      if (!ok) return ctx.reply(errFrame('ما قدرت أرسل التفاعل.', 'تفاعل_انمي'));
      return null;
    }
  },
  {
    id: 'ownerEval',
    name: 'تنفيذ_كود',
    aliases: ['ex', 'eval_js', 'كود_تنفيذ', 'exec_js'],
    category: 'owner',
    description: 'تنفيذ كود JavaScript داخل البوت (للمالك فقط — طريقة YukiBot-MD exec)',
    usage: '.تنفيذ_كود <كود JS>',
    ownerOnly: true,
    async run(ctx) {
      const text = String(ctx.rest || '').trim();
      if (!text) return ctx.reply('اكتب كود JavaScript بعد الأمر.');
      await react(ctx, '🕒');
      const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
      let budget = 10;
      const print = (...args) => {
        if (--budget < 0) return null;
        return ctx.reply(utilFormat(...args));
      };
      try {
        const fn = new AsyncFunction('ctx', 'print', 'args', 'sock', 'msg', `return (${text});`);
        const out = await fn(ctx, print, ctx.args || [], ctx.sock, ctx.msg);
        if (out !== undefined && out !== null) await ctx.reply(typeof out === 'string' ? out : utilFormat(out));
        await react(ctx, '✔️');
        return null;
      } catch {
        try {
          const fn2 = new AsyncFunction('ctx', 'print', 'args', 'sock', 'msg', text);
          const out2 = await fn2(ctx, print, ctx.args || [], ctx.sock, ctx.msg);
          await ctx.reply(out2 === undefined ? 'تم التنفيذ بلا ناتج.' : utilFormat(out2));
          await react(ctx, '✔️');
          return null;
        } catch (err) {
          await react(ctx, '✖️');
          return ctx.reply(errFrame(`خطأ في الكود:\n${truncate(String(err?.message || err), 300)}`, 'تنفيذ_كود'));
        }
      }
    }
  },
  {
    id: 'ownerShell',
    name: 'امر_نظام',
    aliases: ['shell', 'شل', 'امر_شل', 'system_cmd'],
    category: 'owner',
    description: 'تنفيذ أمر نظام داخل البوت (للمالك فقط — طريقة YukiBot-MD exec2)',
    usage: '.امر_نظام <أمر>',
    ownerOnly: true,
    async run(ctx) {
      const cmd = String(ctx.rest || '').trim();
      if (!cmd) return ctx.reply('اكتب أمر النظام بعد الأمر.');
      await react(ctx, '🕒');
      try {
        const run = promisify(childExec);
        const { stdout, stderr } = await run(cmd, { timeout: 20000, maxBuffer: 2 * 1024 * 1024 });
        await react(ctx, '✔️');
        if (stdout?.trim()) await ctx.reply(`\`\`\`\n${truncate(stdout.trim(), 1500)}\n\`\`\``);
        if (stderr?.trim()) await ctx.reply(`\`\`\`\n${truncate(stderr.trim(), 1500)}\n\`\`\``);
        if (!stdout?.trim() && !stderr?.trim()) await ctx.reply('تم التنفيذ بلا ناتج.');
      } catch (err) {
        await react(ctx, '✖️');
        const text = `${err?.stdout || ''}\n${err?.stderr || ''}`.trim() || String(err?.message || err);
        await ctx.reply(errFrame(truncate(text, 1500), 'امر_نظام'));
      }
      return null;
    }
  }
];
