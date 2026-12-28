/**
 * ملف: src/plugins/yuki-11026.js
 * أوامر منقولة من YukiBot-MD (https://github.com/iamDestroy/YukiBot-MD — MIT) بكودها ونقاط الـAPI نفسها:
 *  - .فيس (cmds/downloads/facebook.js: قراءة صفحة الريل/الفيديو واستخراج browser_native_hd_url/sd_url)
 *  - .بينترست (cmds/downloads/pinterest.js: fare.ink /dl/pin و/search/pin)
 *  - .يوتيوب صوت/فيديو (ytmp3.js/ytmp4.js: api.lempi.lat/dl/yta و/dl/ytv بمفتاح montekey28)
 *  - .تحميل العام (يوجّه حسب المنصّة: فيسبوك، بينترست، يوتيوب، تيك توك، إنستغرام، تويتر، ميديا فاير، درايف)
 *  - .وايفو (anime/waifu.js)، .اتشدي (utils/hd.js)، .جيت_كلون (utils/gitclone.js)، .تفاعل_انمي (anime/shares.js)
 *  - أوامر المالك: .تنفيذ_كود (owner/exec.js) و.امر_نظام (owner/exec2.js)
 */
import { errFrame, frame, DIVIDER } from '../lib/frames.js';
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

async function getJson(url, fetchImpl = fetch, ms = 30000, headers = {}) {
  try {
    const res = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': UA, ...headers }, signal: timeoutSignal(ms) });
    if (!res?.ok) return { ok: false, data: null };
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, data: null };
  }
}

async function typing(ctx) {
  try {
    if (ctx.outbound?.typing) await ctx.outbound.typing(ctx.jid);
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

async function downloadFacebook(ctx, link) {
  const target = await getFacebookVideo(link, ctx.fetchImpl || fetch).catch(() => null);
  if (!target?.videoUrl) return ctx.reply(errFrame('ما قدرت أطلع الفيديو من هذا الرابط. جرّب رابطًا آخر أو بعد شوي.', 'فيس'));
  const title = decodeFacebookHtml(target.description || '').trim();
  const caption = `📘 فيسبوك${title ? ` — ${truncate(title, 80)}` : ''}`;
  const ok = await send(ctx, { video: { url: target.videoUrl }, caption, mimetype: 'video/mp4', fileName: 'fb.mp4' });
  if (!ok) return ctx.reply(frame('📘 فيسبوك', ['ما قدرت أرسل الفيديو مباشرة، هذا الرابط:', target.videoUrl]));
  return null;
}

async function downloadPinterest(ctx, link) {
  const res = await getJson(`${PIN_DL}?url=${encodeURIComponent(link)}`, ctx.fetchImpl || fetch, 30000);
  const data = res.ok ? parsePinterest(res.data) : null;
  if (!data) return ctx.reply(errFrame('ما قدرت أطلع محتوى بينترست من هذا الرابط.', 'بينترست'));
  const caption = `📌 بينترست${data.title ? ` — ${truncate(data.title, 60)}` : ''}${data.author ? `\n👤 ${truncate(data.author, 40)}` : ''}`;
  const ok = data.type === 'video'
    ? await send(ctx, { video: { url: data.url }, caption, mimetype: 'video/mp4', fileName: data.filename })
    : await send(ctx, { image: { url: data.url }, caption });
  if (!ok) return ctx.reply(frame('📌 بينترست', ['ما قدرت أرسل الوسائط مباشرة، هذا الرابط:', data.url]));
  return null;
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
  const apis = [
    { url: `${YUKI_API}/dl/instagram?url=${encodeURIComponent(link)}&key=${encodeURIComponent(YUKI_KEY)}`, pick: (r) => (r?.status && r?.data?.[0]?.url ? { url: r.data[0].url, type: 'video' } : null) },
    { url: `https://api.ootaizumi.web.id/downloader/instagram/v1?url=${encodeURIComponent(link)}`, pick: (r) => (r?.status && r?.result?.media?.[0]?.url ? { url: r.result.media[0].url, type: r.result.media[0].isVideo ? 'video' : 'image', author: r.result.metadata?.author || null } : null) },
    { url: `https://api.delirius.online/download/instagram?url=${encodeURIComponent(link)}`, pick: (r) => (r?.status && r?.data?.[0]?.url ? { url: r.data[0].url, type: r.data[0].type || (/\.mp4/i.test(r.data[0].url) ? 'video' : 'image') } : null) },
    { url: `https://api.zenzxz.my.id/download/instagram?url=${encodeURIComponent(link)}`, pick: (r) => (r?.status && r?.result?.url ? { url: r.result.url, type: r.result.is_video ? 'video' : 'image', author: r.result.username || null } : null) }
  ];
  let found = null;
  for (const api of apis) {
    const r = await getJson(api.url, fetchImpl, 30000);
    if (!r.ok) continue;
    found = api.pick(r.data);
    if (found?.url) break;
  }
  if (!found?.url) return ctx.reply(errFrame('ما قدرت أطلع محتوى إنستغرام من هذا الرابط.', 'انستا'));
  const caption = `📸 إنستغرام${found.author ? ` — ${truncate(found.author, 40)}` : ''}`;
  const ok = found.type === 'video'
    ? await send(ctx, { video: { url: found.url }, caption, mimetype: 'video/mp4' })
    : await send(ctx, { image: { url: found.url }, caption });
  if (!ok) return ctx.reply(frame('📸 إنستغرام', ['ما قدرت أرسل الوسائط مباشرة، هذا الرابط:', found.url]));
  return null;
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
    id: 'pinterest',
    name: 'بينترست',
    aliases: ['بنترست', 'بينتر', 'pinterest', 'pin'],
    category: 'tools',
    description: 'تحميل صورة/فيديو بينترست أو البحث عن صور (طريقة YukiBot-MD: fare.ink)',
    usage: '.بينترست <رابط|كلمة بحث>',
    async run(ctx) {
      const text = String(ctx.rest || '').trim();
      if (!text) return ctx.reply('اكتب رابط بينترست أو كلمة بحث. مثال: .بينترست قهوة');
      await typing(ctx);
      if (/^https?:\/\//i.test(text)) return downloadPinterest(ctx, text);
      const list = await fetchPinterestGallery(text, ctx.fetchImpl || fetch);
      if (!list.length) return ctx.reply(`ما لقيت نتائج لـ *${truncate(text, 40)}* في بينترست.`);
      let sent = 0;
      for (const item of list.slice(0, 5)) {
        const caption = `📌 بينترست${item.title ? ` — ${truncate(item.title, 60)}` : ''}${item.name ? `\n👤 ${truncate(item.name, 40)}` : ''}`;
        if (await send(ctx, { image: { url: item.image }, caption })) sent += 1;
      }
      if (!sent) return ctx.reply(errFrame('ما قدرت أرسل الصور من بينترست الآن.', 'بينترست'));
      return null;
    }
  },
  {
    id: 'youtube',
    name: 'يوتيوب',
    aliases: ['يتيوب', 'yt', 'youtube', 'اغنيه', 'صوت_يوتيوب', 'ytmp3', 'mp3', 'فيديو_يوتيوب', 'ytmp4', 'mp4', 'play'],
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
    description: 'تحميل عام من أي رابط (فيسبوك، بينترست، يوتيوب، تيك توك، إنستغرام، تويتر، ميديا فاير، درايف) بطُرق YukiBot-MD',
    usage: '.تحميل <رابط> | .تحميل صوت <رابط يوتيوب>',
    async run(ctx) {
      const raw = String(ctx.rest || '').trim();
      if (!raw) return ctx.reply('اكتب رابطًا بعد الأمر. مثال: .تحميل https://fb.watch/xxxx');
      const link = pickLink(raw);
      if (!link) return ctx.reply('اكتب رابطًا صحيحًا بعد الأمر. مثال: .تحميل https://vt.tiktok.com/xxxx');
      const platform = detectPlatform(link);
      if (!platform) return ctx.reply('الروابط المدعومة: فيسبوك، بينترست، يوتيوب، تيك توك، إنستغرام، تويتر، ميديا فاير، درايف.');
      const first = normalizeArabic((raw.split(/\s+/).filter(Boolean)[0]) || '');
      const mode = ['صوت', 'اغنيه', 'اغنية', 'audio', 'mp3'].includes(first) ? 'audio' : 'video';
      await typing(ctx);
      if (platform === 'facebook') return downloadFacebook(ctx, link);
      if (platform === 'pinterest') return downloadPinterest(ctx, link);
      if (platform === 'youtube') return downloadYoutube(ctx, link, mode);
      if (platform === 'tiktok') return downloadTiktok(ctx, link);
      if (platform === 'instagram') return downloadInstagram(ctx, link);
      if (platform === 'twitter') return downloadTweet(ctx, link);
      if (platform === 'mediafire') return downloadMediafire(ctx, link);
      if (platform === 'drive') return downloadDrive(ctx, link);
      return ctx.reply(errFrame('تعذّر التعامل مع هذا الرابط.', 'تحميل'));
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
