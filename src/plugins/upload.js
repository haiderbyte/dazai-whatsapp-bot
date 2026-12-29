/**
 * ملف: src/plugins/upload.js
 * أمر «.لرابط» (ومرادفه «رفع») — يرفع صورة/فيديو/صوت مردود عليه إلى عدة
 * سيرفرات مجانية بالترتيب حتى ينجح واحد، ويعيد الرابط والحجم واسم السيرفر.
 * 1.10.15: catbox.moe. 1.10.27: سيرفرات أمر tourl من YukiBot-MD (MIT):
 * adofiles ثم fare ثم catbox ثم uguu؛ ويقبل اختيار سيرفر بوسيط اختياري.
 */

import { errFrame, kv } from '../lib/frames.js';
import { mediaTypeOf, resolveInnerMedia } from '../lib/viewonce.js';

/** يحوّل عدد بايتات إلى نص مقروء (B / KB / MB / GB / TB) */
export function formatBytes(bytes, decimals = 2) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const value = n / 1024 ** i;
  const fixed = i === 0 ? Math.round(value) : Number(value.toFixed(decimals));
  return `${fixed} ${units[i]}`;
}

export const CATBOX_API = 'https://catbox.moe/user/api.php';
export const ADO_APIS = 'https://cdn.adoolab.xyz/api/upload';
export const FARE_API = 'https://u.fare.ink/api/upload';
export const UGUU_API = 'https://uguu.se/upload.php';

/** ترتيب السيرفرات الافتراضي للرفع (الدائم أولًا ثم المؤقّت) */
export const UPLOAD_HOSTS = Object.freeze(['adofiles', 'fare', 'catbox', 'uguu']);

/** امتداد الملف من نوع الوسائط */
export function extensionOf(kind, mimetype = '') {
  const mime = String(mimetype || '').toLowerCase();
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('gif')) return 'gif';
  if (mime.includes('mp4')) return 'mp4';
  if (mime.includes('3gp')) return '3gp';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('wav')) return 'wav';
  if (kind === 'video') return 'mp4';
  if (kind === 'audio') return 'ogg';
  return 'jpg';
}

function timeoutSignal(timeoutMs) {
  return typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined;
}

async function readJsonSafe(res) {
  if (typeof res?.json !== 'function') return null;
  try { return await res.json(); } catch { return null; }
}

function isHttpsUrl(url) {
  return typeof url === 'string' && /^https:\/\//i.test(url);
}

/** adofiles (cdn.adoolab.xyz) — JSON base64، الرابط دائم (من YukiBot-MD tourl) */
export async function uploadToAdoFiles(buffer, { filename = 'file.jpg', fetchImpl = null, timeoutMs = 45000 } = {}) {
  if (!buffer || !buffer.length) throw new Error('empty_file');
  const doFetch = fetchImpl || fetch;
  const res = await doFetch(ADO_APIS, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename, data: buffer.toString('base64'), expiration: 'never' }),
    signal: timeoutSignal(timeoutMs)
  });
  const body = await readJsonSafe(res);
  const url = body?.data?.url || body?.url;
  if (!res?.ok || !isHttpsUrl(url)) throw new Error(`adofiles_failed:${res?.status || 'unknown'}`);
  return url;
}

/** fare (u.fare.ink) — multipart باسم الحقل file (من YukiBot-MD tourl) */
export async function uploadToFare(buffer, { filename = 'file.jpg', mimetype = 'image/jpeg', fetchImpl = null, timeoutMs = 45000 } = {}) {
  if (!buffer || !buffer.length) throw new Error('empty_file');
  const doFetch = fetchImpl || fetch;
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimetype || 'application/octet-stream' }), filename);
  const res = await doFetch(FARE_API, { method: 'POST', body: form, signal: timeoutSignal(timeoutMs) });
  const body = await readJsonSafe(res);
  const url = body?.file?.publicUrl || body?.publicUrl || body?.url;
  if (!res?.ok || !isHttpsUrl(url)) throw new Error(`fare_failed:${res?.status || 'unknown'}`);
  return url;
}

/** uguu (uguu.se) — multipart باسم الحقل files[]، الرابط مؤقّت (من YukiBot-MD tourl) */
export async function uploadToUguu(buffer, { filename = 'file.jpg', mimetype = 'image/jpeg', fetchImpl = null, timeoutMs = 45000 } = {}) {
  if (!buffer || !buffer.length) throw new Error('empty_file');
  const doFetch = fetchImpl || fetch;
  const form = new FormData();
  form.append('files[]', new Blob([buffer], { type: mimetype || 'application/octet-stream' }), filename);
  const res = await doFetch(UGUU_API, { method: 'POST', body: form, signal: timeoutSignal(timeoutMs) });
  const body = await readJsonSafe(res);
  const url = body?.files?.[0]?.url;
  if (!res?.ok || !isHttpsUrl(url)) throw new Error(`uguu_failed:${res?.status || 'unknown'}`);
  return url;
}

/** catbox.moe — multipart reqtype=fileupload (المسار الأصلي 1.10.15) */
export async function uploadToCatbox(buffer, { filename = 'file.jpg', mimetype = 'image/jpeg', fetchImpl = null, timeoutMs = 45000 } = {}) {
  if (!buffer || !buffer.length) throw new Error('empty_file');
  const doFetch = fetchImpl || fetch;
  const form = new FormData();
  form.append('reqtype', 'fileupload');
  form.append('fileToUpload', new Blob([buffer], { type: mimetype || 'application/octet-stream' }), filename);
  const res = await doFetch(CATBOX_API, { method: 'POST', body: form, signal: timeoutSignal(timeoutMs) });
  const text = String((await res.text?.()) ?? '').trim();
  if (!res?.ok || !/^https?:\/\//i.test(text)) {
    throw new Error(`catbox_failed:${res?.status || 'unknown'}:${text.slice(0, 120)}`);
  }
  return text.split(/\s+/)[0];
}

const HOST_UPLOADERS = Object.freeze({
  adofiles: uploadToAdoFiles,
  fare: uploadToFare,
  catbox: uploadToCatbox,
  uguu: uploadToUguu
});

/** يجرّب السيرفرات بالترتيب حتى ينجح أول واحد، ويرجع { link, server } */
export async function uploadToHosts(buffer, opts = {}) {
  const wanted = String(opts.server || '').trim().toLowerCase();
  const order = wanted && wanted !== 'auto' && HOST_UPLOADERS[wanted] ? [wanted] : [...UPLOAD_HOSTS];
  const errors = [];
  for (const name of order) {
    try {
      const link = await HOST_UPLOADERS[name](buffer, opts);
      return { link, server: name };
    } catch (err) {
      errors.push(`${name}:${String(err?.message || err).slice(0, 80)}`);
    }
  }
  const err = new Error(`all_upload_hosts_failed:${errors.join(' | ').slice(0, 300)}`);
  err.errors = errors;
  throw err;
}

/** نوع الوسائط من الاقتباس أو من رسالة الأمر نفسها */
function mediaInfoOf(ctx) {
  const quoted = ctx.quotedRaw || ctx.quoted || null;
  if (quoted) {
    const kind = mediaTypeOf(quoted);
    const inner = resolveInnerMedia(quoted);
    if (kind && ['image', 'video', 'audio'].includes(kind)) {
      return { which: 'quoted', kind, mimetype: String(inner?.mimetype || '').toLowerCase() };
    }
  }
  const own = ctx.msg?.message || null;
  if (own) {
    const kind = mediaTypeOf(own);
    const inner = resolveInnerMedia(own);
    if (kind && ['image', 'video', 'audio'].includes(kind)) {
      return { which: 'message', kind, mimetype: String(inner?.mimetype || '').toLowerCase() };
    }
  }
  return null;
}

export const uploadCommands = [
  {
    id: 'uploadLink',
    name: 'لرابط',
    aliases: ['رابط', 'رفع_رابط', 'رفع', 'catbox', 'upload_link'],
    category: 'tools',
    description: 'رفع صورة/فيديو/صوت مردود عليه إلى سيرفرات مجانية (adofiles/fare/catbox/uguu) وإرجاع الرابط والحجم',
    usage: '.لرابط [adofiles|fare|catbox|uguu|auto] (رد على صورة أو فيديو أو صوت)',
    async run(ctx) {
      const info = mediaInfoOf(ctx);
      if (!info) return ctx.reply('ردّ على صورة أو فيديو أو صوت واكتب: .لرابط');
      if (typeof ctx.downloadMedia !== 'function' && !ctx.runtime?.viewOnceVault?.getCaptured) {
        return ctx.reply(errFrame('التنزيل غير متاح حاليًا.', 'لرابط'));
      }
      const wanted = String(ctx.args?.[0] || '').trim().toLowerCase();
      if (wanted && wanted !== 'auto' && !UPLOAD_HOSTS.includes(wanted)) {
        return ctx.reply(`سيرفر غير معروف. المتاح: ${UPLOAD_HOSTS.join('، ')} أو auto`);
      }
      let dl = null;
      if (typeof ctx.downloadMedia === 'function') {
        dl = await ctx.downloadMedia(info.which === 'message' ? 'message' : 'quoted');
      }
      if (!dl?.buffer) {
        const captured = ctx.runtime?.viewOnceVault?.getCaptured?.(ctx.quotedId);
        if (captured?.buffer) dl = { buffer: captured.buffer, tooBig: false };
      }
      if (!dl?.buffer) return ctx.reply(errFrame('تعذّر تنزيل الوسائط، جرّب ترد عليها ثاني.', 'لرابط'));
      if (dl.tooBig) return ctx.reply(errFrame('حجم الملف كبير على الرفع.', 'لرابط'));

      const mimetype = String(dl.mimetype || info.mimetype || (info.kind === 'video' ? 'video/mp4' : info.kind === 'audio' ? 'audio/ogg' : 'image/jpeg')).toLowerCase();
      const filename = `dazai-${Date.now()}.${extensionOf(info.kind, mimetype)}`;
      try {
        const { link: url, server } = await uploadToHosts(dl.buffer, {
          filename,
          mimetype,
          fetchImpl: ctx.fetchImpl || null,
          server: wanted
        });
        return ctx.panel('🔗 تم الرفع', [
          kv('الرابط', url),
          kv('الحجم', formatBytes(dl.buffer.length)),
          kv('النوع', info.kind === 'image' ? 'صورة' : info.kind === 'video' ? 'فيديو' : 'صوت'),
          kv('السيرفر', server)
        ], {
          buttons: [{ id: 'cmd:menu', text: '📋 الأوامر' }]
        });
      } catch (err) {
        ctx.logger?.warn?.({ err: err?.message }, 'فشل الرفع إلى كل السيرفرات');
        return ctx.reply(errFrame('تعذّر الرفع على كل السيرفرات حاليًا، جرّب بعد شوي.', 'لرابط'));
      }
    }
  }
];
