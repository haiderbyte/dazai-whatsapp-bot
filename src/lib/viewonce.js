/**
 * ملف: src/lib/viewonce.js
 * الوظيفة: أدوات رسائل «العرض مرة واحدة» في واتساب: كشف أغلفتها
 *         (viewOnceMessage وviewOnceMessageV2 وviewOnceMessageV2Extension)
 *         وفكّها لاستخراج الوسائط الداخلية (صورة/فيديو/صوت/مستند) ونوعها،
 *         حتى نعرضها كرسالة عادية أو نحفظها. بلا أي اعتماد على مكتبات خارجية.
 */

/** أسماء أغلفة «العرض مرة واحدة» في بروتوكول واتساب */
export const VIEW_ONCE_TYPES = Object.freeze([
  'viewOnceMessage',
  'viewOnceMessageV2',
  'viewOnceMessageV2Extension'
]);

/** مفاتيح الوسائط المدعومة ونوعها المبسّط */
export const MEDIA_KINDS = Object.freeze({
  imageMessage: 'image',
  videoMessage: 'video',
  audioMessage: 'audio',
  stickerMessage: 'sticker',
  documentMessage: 'document'
});

/** هل الرسالة غلاف «عرض مرة واحدة»؟ */
export function isViewOnceWrapper(message) {
  if (!message || typeof message !== 'object') return false;
  return VIEW_ONCE_TYPES.some((key) => message[key] && typeof message[key] === 'object' && message[key].message);
}

/**
 * يفكّ أغلفة «العرض مرة واحدة» (حتى لو تكرّرت) ويرجع الرسالة الداخلية.
 * لو لم تكن مغلّفة يرجع الرسالة نفسها كما هي.
 */
export function unwrapViewOnce(message) {
  let current = message;
  for (let depth = 0; depth < 4; depth += 1) {
    if (!current || typeof current !== 'object') break;
    let next = null;
    for (const key of VIEW_ONCE_TYPES) {
      if (current[key]?.message && typeof current[key].message === 'object') {
        next = current[key].message;
        break;
      }
    }
    if (!next) break;
    current = next;
  }
  return current || message;
}

/** مفتاح الوسائط داخل رسالة (بعد فكّ الغلاف إن وجد) */
export function mediaKeyOf(message) {
  const inner = unwrapViewOnce(message);
  if (!inner || typeof inner !== 'object') return null;
  for (const key of Object.keys(MEDIA_KINDS)) {
    if (inner[key]) return key;
  }
  return null;
}

/** نوع الوسائط المبسّط: image | video | audio | sticker | document | null */
export function mediaTypeOf(message) {
  const key = mediaKeyOf(message);
  return key ? MEDIA_KINDS[key] : null;
}

/**
 * يستخرج وسائط رسالة «عرض مرة واحدة» فقط (يرجع null لو لم تكن مغلّفة
 * أو لم تحوِ وسائط مدعومة).
 * @returns {{ kind: string, mediaKey: string, media: object, message: object } | null}
 */
export function extractViewOnceMedia(message) {
  if (!isViewOnceWrapper(message)) return null;
  const inner = unwrapViewOnce(message);
  const mediaKey = mediaKeyOf(inner);
  if (!mediaKey) return null;
  return { kind: MEDIA_KINDS[mediaKey], mediaKey, media: inner[mediaKey], message: inner };
}

/** لقطة نصية قصيرة من تعليق الوسائط (caption) إن وجد */
export function mediaCaption(message) {
  const inner = unwrapViewOnce(message);
  const key = mediaKeyOf(inner);
  const cap = key ? inner?.[key]?.caption : '';
  return typeof cap === 'string' ? cap.trim() : '';
}

/**
 * يبني هدف تنزيل الوسائط للرسالة المردود عليها بمفتاحها الأصلي:
 * id وparticipant وremoteJid من الرسالة المردود عليها نفسها (من contextInfo)،
 * لا من رسالة الأمر. يُبقي الرسالة الأصلية بغلافها إن كانت «عرض مرة واحدة».
 * يرجع null لو ما فيه وسائط أو غاب معرّف الرسالة الأصلية (لا نخمّن مفتاحًا).
 */
export function buildQuotedMediaTarget({
  jid,
  quotedMessage,
  quotedId,
  quotedParticipant = null,
  fromMe = false
} = {}) {
  if (!quotedMessage || typeof quotedMessage !== 'object') return null;
  const remoteJid = jid ? String(jid) : '';
  const id = quotedId ? String(quotedId) : '';
  if (!remoteJid || !id) return null;
  const inner = unwrapViewOnce(quotedMessage);
  const mediaKey = mediaKeyOf(inner);
  const media = mediaKey ? inner?.[mediaKey] : null;
  if (!mediaKey || !media) return null;
  const key = {
    remoteJid,
    id,
    ...(quotedParticipant ? { participant: String(quotedParticipant) } : {}),
    fromMe: Boolean(fromMe)
  };
  return {
    key,
    message: quotedMessage,
    inner,
    mediaKey,
    media,
    viewOnce: isViewOnceWrapper(quotedMessage)
  };
}

/**
 * يبني هدف تنزيل لوسائط الرسالة الواردة نفسها (مثل الحفظ التلقائي لعرض مرة واحدة).
 */
export function buildOwnMediaTarget(msg) {
  const message = msg?.message;
  if (!message || typeof message !== 'object') return null;
  if (!msg?.key?.id) return null;
  const inner = unwrapViewOnce(message);
  const mediaKey = mediaKeyOf(inner);
  const media = mediaKey ? inner?.[mediaKey] : null;
  if (!mediaKey || !media) return null;
  return {
    key: msg.key,
    message,
    inner,
    mediaKey,
    media,
    viewOnce: isViewOnceWrapper(message)
  };
}

/**
 * هل الرسالة فقدت ما يكفي لتنزيل وسائطها؟ (بلا رابط ولا مسار مباشر ولا مفتاح وسائط)
 * تُستخدم لرسالة «العرض مرة واحدة» التي انتهت صلاحيتها أو فُتحت سابقًا.
 */
export function mediaLooksExpired(target) {
  const media = target?.media;
  if (!media || typeof media !== 'object') return true;
  const hasLocator = Boolean(media.url || media.directPath);
  return !hasLocator && !media.mediaKey;
}
