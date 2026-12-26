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
  logger = null
} = {}) {
  const details = [];
  const fail = (error, reason, extra = {}) => ({ buffer: null, tooBig: false, error, reason, details, source: null, ...extra });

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
    try {
      const result = await withTimeout(download(waMessage), label.includes('after-update') ? retryTimeoutMs : timeoutMs);
      if (result && result.length) return result;
      details.push(`${label}: empty result`);
    } catch (err) {
      const info = errorInfo(err);
      details.push(`${label}: ${formatErrorInfo(info)}`);
      logger?.debug?.({ err: info.message, status: info.status }, 'فشل تنزيل الوسائط');
    }
    return null;
  };

  const tryContent = async (label) => {
    if (typeof downloadContent !== 'function') return null;
    try {
      const result = await withTimeout(
        downloadContent({ target, media: target.media, mediaKey: target.mediaKey, kind: target.kind }),
        contentTimeoutMs
      );
      if (result && result.length) return result;
      details.push(`${label}: empty result`);
    } catch (err) {
      const info = errorInfo(err);
      details.push(`${label}: ${formatErrorInfo(info)}`);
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
  if (!buffer && typeof updateMedia === 'function') {
    didUpdate = true;
    // updateMediaMessage يتوقّع محتوى وسائط مباشرًا بلا غلاف viewOnce
    const normalized = {
      key: target.key,
      message: target.inner || unwrapViewOnce(target.message)
    };
    let updatedMessage = normalized;
    try {
      const updated = await withTimeout(updateMedia(normalized), updateTimeoutMs, 'media_update_timeout');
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
    return fail(target.viewOnce ? 'expired' : 'failed', reason);
  }

  if (buffer.length > maxBytes) {
    details.push(`actual size ${buffer.length} > ${maxBytes}`);
    return { buffer: null, tooBig: true, error: 'too_big', reason: 'too_big', details, source: null };
  }
  return { buffer, tooBig: false, error: null, reason: null, details, source };
}
