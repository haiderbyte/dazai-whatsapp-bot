/**
 * ملف: src/lib/media-download.js
 * الوظيفة: تنزيل وسائط رسالة (مردود عليها أو عرض مرة واحدة) مع إعادة محاولة
 *         ذكية: نجرب التنزيل المباشر أولًا، وإذا فشل نطلب من واتساب إعادة رفع
 *         الوسائط عبر updateMediaMessage (يحل مشكلة «العرض مرة واحدة» التو
 *         تحتاج media retry)، ثم نجرب التنزيل مرة ثانية.
 *         مستقل عن Baileys: يستقبل دوال التنزيل والتحديث من الخارج ليكون قابلًا للاختبار.
 */

import { unwrapViewOnce, mediaLooksExpired } from './viewonce.js';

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

/**
 * ينزّل وسائط هدف (انظر buildQuotedMediaTarget / buildOwnMediaTarget).
 * @param {object} args
 * @param {{ key: object, message: object, inner?: object, media?: object, viewOnce?: boolean }} args.target
 * @param {(waMessage: object) => Promise<Buffer|null>} args.download
 * @param {((waMessage: object) => Promise<object|null>)|null} [args.updateMedia]
 * @param {number} [args.maxBytes]
 * @param {number} [args.timeoutMs]
 * @param {number} [args.retryTimeoutMs]
 * @param {number} [args.updateTimeoutMs]
 * @param {object|null} [args.logger]
 * @returns {Promise<{ buffer: Buffer|null, tooBig: boolean, error: string|null }>}
 */
export async function downloadTargetMedia({
  target,
  download,
  updateMedia = null,
  maxBytes = Infinity,
  timeoutMs = 45000,
  retryTimeoutMs = 30000,
  updateTimeoutMs = 20000,
  logger = null
} = {}) {
  if (!target?.key?.id || !target?.message || typeof download !== 'function') {
    return { buffer: null, tooBig: false, error: 'invalid' };
  }

  const declared = target.media?.fileLength ? Number(target.media.fileLength) : 0;
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { buffer: null, tooBig: true, error: 'too_big' };
  }
  if (mediaLooksExpired(target)) {
    return { buffer: null, tooBig: false, error: 'expired' };
  }

  const attempt = async (waMessage, limitMs) => {
    const result = await withTimeout(download(waMessage), limitMs);
    return result || null;
  };

  let buffer = null;
  try {
    // نمرّر الرسالة الأصلية بغلافها ومكنونها إن وُجد؛ Baileys يفكّ الأغلفة بنفسه
    buffer = await attempt({ key: target.key, message: target.message }, timeoutMs);
  } catch (err) {
    logger?.debug?.({ err: err?.message }, 'فشل تنزيل الوسائط مباشرة');
  }

  if (!buffer && typeof updateMedia === 'function') {
    try {
      // updateMediaMessage يتوقّع محتوى وسائط مباشرًا بلا غلاف viewOnce
      const normalized = {
        key: target.key,
        message: target.inner || unwrapViewOnce(target.message)
      };
      const updated = await withTimeout(updateMedia(normalized), updateTimeoutMs, 'media_update_timeout');
      const updatedMessage =
        updated && typeof updated === 'object' && updated.message
          ? { key: updated.key || target.key, message: updated.message }
          : normalized;
      buffer = await attempt(updatedMessage, retryTimeoutMs);
    } catch (err) {
      logger?.debug?.({ err: err?.message }, 'تعذّر طلب إعادة رفع الوسائط');
    }
  }

  if (!buffer) {
    return { buffer: null, tooBig: false, error: target.viewOnce ? 'expired' : 'failed' };
  }
  if (buffer.length > maxBytes) {
    return { buffer: null, tooBig: true, error: 'too_big' };
  }
  return { buffer, tooBig: false, error: null };
}
