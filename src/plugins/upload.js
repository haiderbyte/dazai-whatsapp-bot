/**
 * ملف: src/plugins/upload.js
 * الوظيفة: أمر «.لرابط» (ومرادفه «رابط») — يرد على صورة/فيديو/صوت فينزّل
 *         الوسائط ويرفعها إلى catbox.moe ويعيد الرابط مع حجم الملف.
 * إضافة 1.10.15 (طلب المالك): POST https://catbox.moe/user/api.php
 *         reqtype=fileupload ثم الرد بالرابط والحجم (formatBytes).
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

/**
 * رفع Buffer إلى catbox.moe وإرجاع الرابط (يرمي خطأ عند الفشل).
 * @param {Buffer} buffer
 * @param {{ filename?: string, mimetype?: string, fetchImpl?: Function, timeoutMs?: number }} opts
 */
export async function uploadToCatbox(buffer, { filename = 'file.jpg', mimetype = 'image/jpeg', fetchImpl = null, timeoutMs = 45000 } = {}) {
  if (!buffer || !buffer.length) throw new Error('empty_file');
  const doFetch = fetchImpl || fetch;
  const form = new FormData();
  form.append('reqtype', 'fileupload');
  form.append('fileToUpload', new Blob([buffer], { type: mimetype || 'application/octet-stream' }), filename);
  const res = await doFetch(CATBOX_API, {
    method: 'POST',
    body: form,
    signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined
  });
  const text = String((await res.text?.()) ?? '').trim();
  if (!res?.ok || !/^https?:\/\//i.test(text)) {
    throw new Error(`catbox_failed:${res?.status || 'unknown'}:${text.slice(0, 120)}`);
  }
  return text.split(/\s+/)[0];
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
    description: 'رفع صورة/فيديو/صوت مردود عليه إلى catbox.moe وإرجاع الرابط والحجم',
    usage: '.لرابط (رد على صورة أو فيديو أو صوت)',
    async run(ctx) {
      const info = mediaInfoOf(ctx);
      if (!info) {
        return ctx.reply('ردّ على صورة أو فيديو أو صوت واكتب: .لرابط');
      }
      if (typeof ctx.downloadMedia !== 'function' && !ctx.runtime?.viewOnceVault?.getCaptured) {
        return ctx.reply(errFrame('التنزيل غير متاح حاليًا.', 'لرابط'));
      }
      let dl = null;
      if (typeof ctx.downloadMedia === 'function') {
        dl = await ctx.downloadMedia(info.which === 'message' ? 'message' : 'quoted');
      }
      if (!dl?.buffer) {
        const captured = ctx.runtime?.viewOnceVault?.getCaptured?.(ctx.quotedId);
        if (captured?.buffer) dl = { buffer: captured.buffer, tooBig: false };
      }
      if (!dl?.buffer) {
        return ctx.reply(errFrame('تعذّر تنزيل الوسائط، جرّب ترد عليها ثاني.', 'لرابط'));
      }
      if (dl.tooBig) return ctx.reply(errFrame('حجم الملف كبير على الرفع.', 'لرابط'));

      const mimetype = String(dl.mimetype || info.mimetype || (info.kind === 'video' ? 'video/mp4' : info.kind === 'audio' ? 'audio/ogg' : 'image/jpeg')).toLowerCase();
      const filename = `dazai-${Date.now()}.${extensionOf(info.kind, mimetype)}`;
      try {
        const url = await uploadToCatbox(dl.buffer, {
          filename,
          mimetype,
          fetchImpl: ctx.fetchImpl || null
        });
        return ctx.panel('🔗 تم الرفع', [
          kv('الرابط', url),
          kv('الحجم', formatBytes(dl.buffer.length)),
          kv('النوع', info.kind === 'image' ? 'صورة' : info.kind === 'video' ? 'فيديو' : 'صوت')
        ], {
          buttons: [{ id: 'cmd:menu', text: 'الأوامر' }]
        });
      } catch (err) {
        ctx.logger?.warn?.({ err: err?.message }, 'فشل الرفع إلى catbox');
        return ctx.reply(errFrame('تعذّر الرفع إلى catbox حاليًا، جرّب بعد شوي.', 'لرابط'));
      }
    }
  }
];
