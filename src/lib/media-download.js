/**
 * ملف: src/lib/media-download.js
 * الوظيفة: تنزيل وسائط رسالة (مردود عليها أو عرض مرة واحدة) بعدة مسارات
 *         مع تسجيل سبب الفشل بدقة:
 *         1) downloadMediaMessage (Baileys) على الرسالة كما هي.
 *         2) تنزيل مباشر من محتوى الوسائط الداخلية عبر downloadContentFromMessage
 *            (نفس أسلوب GataBot-MD في plugins/_antiviewonce.js).
 *         3) طلب إعادة رفع الوسائط من المرسل عبر updateMediaMessage ثم إعادة
 *            التنزيل (media retry كما في توثيق Baileys).
 *         مستقل عن Baileys: يستقبل دوال التنزيل والتحديث من الخارج ليكون قابلًا للاختبار.
 */

import { unwrapViewOnce, mediaProblem, mediaNeedsFreshLocator } from './viewonce.js';

/** يغلّف وعدًا بمهلة زمنية، مع تنظيف المؤقت دائمًا */
export function withTimeout(promise, ms = 45000, label = 'media_timeout') {
  let timer = null;
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(label)), ms);
    if (typeof timer?.unref === 'function') timer.unref();
  });
  return Promise.race([Promise.resolve(promise), guard]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** ملخص خطأ آمن للسجلات (رسالة + رمز الحالة إن وجد) */
export function errorInfo(err) {
  if (!err) return null;
  const status = err?.output?.statusCode ?? err?.status ?? null;
  const code = err?.data?.code ?? err?.code ?? null;
  return {
    name: err?.name || 'Error',
    message: String(err?.message || err),
    status: typeof status === 'number' ? status : null,
    code: code ?? null
  };
}

function formatErrorInfo(info) {
  if (!info) return '';
  const parts = [`${info.name}: ${info.message}`];
  if (info.status) parts.push(`status ${info.status}`);
  if (info.code !== null && info.code !== undefined) parts.push(`code ${info.code}`);
  return parts.join(' ');
}

/** مختصر stack الخطأ للسجلات وتشخيص المالك (أول 4 أسطر وبحد 400 حرف) */
export function shortStack(err, maxLines = 4, maxLength = 400) {
  if (!err) return '';
  const raw = String(err.stack || err.message || err);
  const lines = raw.split('\n').slice(0, maxLines).join(' | ');
  return lines.length > maxLength ? lines.slice(0, maxLength) : lines;
}

/**
 * ينزّل وسائط هدف (انظر buildQuotedMediaTarget / buildOwnMediaTarget).
 * @param {object} args
 * @param {{ key: object, message: object, inner?: object, media?: object, mediaKey?: string, kind?: string, viewOnce?: boolean }} args.target
 * @param {(waMessage: object) => Promise<Buffer|null>} args.download
 * @param {((args: object) => Promise<Buffer|null>)|null} [args.downloadContent] تنزيل مباشر من محتوى الوسائط (GataBot style)
 * @param {((waMessage: object) => Promise<object|null>)|null} [args.updateMedia]
 * @param {number} [args.maxBytes]
 * @param {object|null} [args.logger]
 * @returns {Promise<{ buffer: Buffer|null, tooBig: boolean, error: string|null, reason: string|null, details: string[], source?: string|null }>}
 */
export async function downloadTargetMedia({
  target,
  download,
  downloadContent = null,
  updateMedia = null,
  maxBytes = Infinity,
  timeoutMs = 45000,
  retryTimeoutMs = 30000,
  updateTimeoutMs = 20000,
  contentTimeoutMs = 45000,
  deadlineAt = 0,
  logger = null
} = {}) {
  const details = [];
  const fail = (error, reason, extra = {}) => ({ buffer: null, tooBig: false, error, reason, details, source: null, ...extra });
  // 1.10.6: مهلة كلية اختيارية (deadlineAt) حتى لا يعلّق الرد أبدًا
  const deadlineLeft = () => (deadlineAt ? deadlineAt - Date.now() : Infinity);
  const stepTimeout = (ms) => {
    const left = deadlineLeft();
    if (left === Infinity) return ms;
    return Math.max(0, Math.min(ms, left));
  };
  const expired = () => {
    if (!deadlineAt) return false;
    if (deadlineLeft() <= 0) {
      details.push('deadline exceeded');
      return true;
    }
    return false;
  };

  if (!target?.key?.id || !target?.message || typeof download !== 'function') {
    details.push('invalid target or download function');
    return fail('invalid', 'invalid_target');
  }

  const declared = target.media?.fileLength ? Number(target.media.fileLength) : 0;
  if (Number.isFinite(declared) && declared > maxBytes) {
    details.push(`declared size ${declared} > ${maxBytes}`);
    return { buffer: null, tooBig: true, error: 'too_big', reason: 'too_big', details, source: null };
  }

  // مفتاح وسائط فارغ/مفقود = ما ينفع تنزيل ولا طلب إعادة رفع
  const problem = mediaProblem(target);
  if (problem) {
    details.push(`target: ${problem}`);
    logger?.debug?.({ reason: problem }, 'وسائط الرسالة ناقصة قبل التنزيل');
    return fail(target.viewOnce ? 'expired' : 'failed', problem);
  }

  const tryDownload = async (waMessage, label) => {
    if (expired()) return null;
    try {
      const result = await withTimeout(download(waMessage), stepTimeout(label.includes('after-update') ? retryTimeoutMs : timeoutMs));
      if (result && result.length) return result;
      details.push(`${label}: empty result`);
    } catch (err) {
      const info = errorInfo(err);
      details.push(`${label}: ${formatErrorInfo(info)} | stack: ${shortStack(err)}`);
      logger?.debug?.({ err: info.message, status: info.status }, 'فشل تنزيل الوسائط');
    }
    return null;
  };

  const tryContent = async (label) => {
    if (typeof downloadContent !== 'function') return null;
    if (expired()) return null;
    try {
      const result = await withTimeout(
        downloadContent({ target, media: target.media, mediaKey: target.mediaKey, kind: target.kind }),
        stepTimeout(contentTimeoutMs)
      );
      if (result && result.length) return result;
      details.push(`${label}: empty result`);
    } catch (err) {
      const info = errorInfo(err);
      details.push(`${label}: ${formatErrorInfo(info)} | stack: ${shortStack(err)}`);
      logger?.debug?.({ err: info.message, status: info.status }, 'فشل التنزيل المباشر لمحتوى الوسائط');
    }
    return null;
  };

  let buffer = null;
  let source = null;
  const originalWaMessage = { key: target.key, message: target.message };

  if (!mediaNeedsFreshLocator(target)) {
    buffer = await tryDownload(originalWaMessage, 'download');
    if (buffer) source = 'download';
    if (!buffer) {
      buffer = await tryContent('direct');
      if (buffer) source = 'direct';
    }
  } else {
    details.push('target: no url/directPath, trying media retry first');
  }

  let didUpdate = false;
  let updateFailed = false;
  if (!buffer && typeof updateMedia === 'function' && !expired()) {
    didUpdate = true;
    // updateMediaMessage يتوقّع محتوى وسائط مباشرًا بلا غلاف viewOnce
    const normalized = {
      key: target.key,
      message: target.inner || unwrapViewOnce(target.message)
    };
    let updatedMessage = normalized;
    try {
      const updated = await withTimeout(updateMedia(normalized), stepTimeout(updateTimeoutMs), 'media_update_timeout');
      if (updated && typeof updated === 'object' && updated.message) {
        updatedMessage = { key: updated.key || target.key, message: updated.message };
      }
    } catch (err) {
      updateFailed = true;
      const info = errorInfo(err);
      details.push(`updateMedia: ${formatErrorInfo(info)}`);
      logger?.debug?.({ err: info.message, status: info.status }, 'تعذّر طلب إعادة رفع الوسائط');
    }
    if (!updateFailed) {
      // بعد النجاح قد تكون بيانات الوسائط نفسها تغيّرت في مكانها (target.media)
      buffer = await tryContent('direct-after-update');
      if (buffer) source = 'direct-after-update';
      if (!buffer) {
        buffer = await tryDownload(updatedMessage, 'download-after-update');
        if (buffer) source = 'download-after-update';
      }
    }
  } else if (!buffer && mediaNeedsFreshLocator(target)) {
    details.push('target: no locator and no updateMedia available');
  }

  if (!buffer) {
    let reason = 'download_failed';
    if (didUpdate) reason = updateFailed ? 'retry_failed' : 'retry_download_failed';
    else if (mediaNeedsFreshLocator(target)) reason = 'no_locator';
    if (deadlineAt && deadlineLeft() <= 0) reason = 'timeout';
    return fail(target.viewOnce ? 'expired' : 'failed', reason);
  }

  if (buffer.length > maxBytes) {
    details.push(`actual size ${buffer.length} > ${maxBytes}`);
    return { buffer: null, tooBig: true, error: 'too_big', reason: 'too_big', details, source: null };
  }
  return { buffer, tooBig: false, error: null, reason: null, details, source };
}

/**
 * إضافة 1.10.4: يجمع بثّ downloadContentFromMessage في Buffer مع حد أقصى للحجم.
 * إضافة 1.10.6: مهلة اختيارية لقراءة البث (timeoutMs) حتى لا يعلّق الرد لو توقّف التنزيل.
 */
export async function collectStreamToBuffer(stream, { maxBytes = Infinity, timeoutMs = 0 } = {}) {
  if (!stream) return { buffer: Buffer.alloc(0), tooBig: false };
  if (Buffer.isBuffer(stream)) {
    if (stream.length > maxBytes) return { buffer: null, tooBig: true };
    return { buffer: stream, tooBig: false };
  }
  const chunks = [];
  let total = 0;
  let tooBig = false;
  const consume = async () => {
    for await (const chunk of stream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (total + buf.length > maxBytes) {
        tooBig = true;
        try {
          stream.destroy?.();
        } catch {
          // تجاهل
        }
        return { buffer: null, tooBig: true };
      }
      chunks.push(buf);
      total += buf.length;
    }
    return { buffer: Buffer.concat(chunks), tooBig };
  };
  if (!timeoutMs || timeoutMs <= 0) return consume();
  let timer = null;
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => {
      try {
        stream.destroy?.();
      } catch {
        // تجاهل
      }
      reject(new Error('content_stream_timeout'));
    }, timeoutMs);
    if (typeof timer?.unref === 'function') timer.unref();
  });
  try {
    return await Promise.race([consume(), guard]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * إضافة 1.10.4 — الأساس الجديد لأمر `.شوف` (نفس أسلوب GataBot-MD `_antiviewonce.js`
 * وBot.medo `_antiviewonce.js`): تنزيل المحتوى الداخلي مباشرة عبر
 * `downloadContentFromMessage(inner, type.split('/')[0])`، حيث inner هو
 * imageMessage/videoMessage/audioMessage من الاقتباس، ثم إرجاع Buffer.
 * @param {object} args
 * @param {object} args.media محتوى الوسائط الداخلي (imageMessage/videoMessage/audioMessage)
 * @param {string} args.type نوع Baileys: image | video | audio (من mimetype.split('/')[0])
 * @param {(media: object, type: string) => Promise<AsyncIterable|Buffer>} args.downloadContent
 */
export async function downloadInnerContent({
  inner,
  media,
  type,
  maxBytes = Infinity,
  timeoutMs = 45000,
  streamTimeoutMs = 0,
  downloadContent,
  logger = null
} = {}) {
  const details = [];
  const fail = (error, reason, extra = {}) => ({ buffer: null, tooBig: false, error, reason, details, source: null, ...extra });
  const body = media || inner;
  if (!body || typeof body !== 'object' || typeof downloadContent !== 'function') {
    details.push('content: invalid inner media or downloadContent');
    return fail('invalid', 'invalid_target');
  }
  const declared = body.fileLength ? Number(body.fileLength) : 0;
  if (Number.isFinite(declared) && declared > maxBytes) {
    details.push(`declared size ${declared} > ${maxBytes}`);
    return { buffer: null, tooBig: true, error: 'too_big', reason: 'too_big', details, source: null };
  }
  const contentType = String(type || 'image').toLowerCase();
  const startedAt = Date.now();
  const budget = timeoutMs > 0 ? timeoutMs : 45000;
  try {
    const stream = await withTimeout(downloadContent(body, contentType), budget, 'content_timeout');
    // 1.10.6: قراءة البث ضمن نفس المهلة — لو توقّف التنزيل نفكّ البث ونرجع فشل بدل التعليق
    const left = Math.max(1, budget - (Date.now() - startedAt));
    const streamBudget = streamTimeoutMs > 0 ? Math.min(streamTimeoutMs, left) : left;
    const collected = await collectStreamToBuffer(stream, { maxBytes, timeoutMs: streamBudget });
    if (collected.tooBig) {
      details.push('actual size > maxBytes');
      return { buffer: null, tooBig: true, error: 'too_big', reason: 'too_big', details, source: null };
    }
    if (collected.buffer.length) {
      return { buffer: collected.buffer, tooBig: false, error: null, reason: null, details, source: 'content' };
    }
    details.push('content: empty result');
  } catch (err) {
    const info = errorInfo(err);
    details.push(`content: ${formatErrorInfo(info)} | stack: ${shortStack(err)}`);
    logger?.debug?.(
      { err: info.message, status: info.status, type: contentType },
      'فشل تنزيل المحتوى الداخلي عبر downloadContentFromMessage'
    );
  }
  return fail('failed', 'content_failed');
}
