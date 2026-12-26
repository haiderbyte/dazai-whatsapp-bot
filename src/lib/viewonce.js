/**
 * ملف: src/lib/viewonce.js
 * الوظيفة: أدوات رسائل «العرض مرة واحدة» في واتساب: كشف أغلفتها
 *         (viewOnceMessage وviewOnceMessageV2 وviewOnceMessageV2Extension)
 *         وفكّها لاستخراج الوسائط الداخلية (صورة/فيديو/صوت/مستند) ونوعها،
 *         حتى نعرضها كرسالة عادية أو نحفظها. بلا أي اعتماد على مكتبات خارجية.
 *
 * إضافة 1.10.3: فحص سلامة بيانات الوسائط (مفتاح mediaKey فارغ/ناقص كما
 *         يحدث في اقتباس «العرض مرة واحدة» بعد تحديث واتساب)، واختيار النسخة
 *         الأصلية المحفوظة من الرسالة بدل الاقتباس الناقص، ومخزن مؤقت صغير
 *         لوسائط «العرض مرة واحدة» تُلتقط لحظة وصولها.
 */

/** أسماء أغلفة «العرض مرة واحدة» في بروتوكول واتساب */
export const VIEW_ONCE_TYPES = Object.freeze([
  'viewOnceMessage',
  'viewOnceMessageV2',
  'viewOnceMessageV2Extension'
]);

/** أغلفة إضافية قد تحيط بالوسائط (تُفك كما يفعل Baileys في normalizeMessageContent) */
const EXTRA_WRAPPER_TYPES = Object.freeze(['ephemeralMessage', 'documentWithCaptionMessage']);

/** مفاتيح الوسائط المدعومة ونوعها المبسّط */
export const MEDIA_KINDS = Object.freeze({
  imageMessage: 'image',
  videoMessage: 'video',
  audioMessage: 'audio',
  stickerMessage: 'sticker',
  documentMessage: 'document',
  ptvMessage: 'video'
});

/** هل الرسالة غلاف «عرض مرة واحدة»؟ (مباشر أو داخل ephemeral/documentWithCaption) */
export function isViewOnceWrapper(message) {
  return Boolean(viewOnceWrapperType(message));
}

/** اسم غلاف «العرض مرة واحدة» إن وُجد (يتجاوز ephemeralMessage/documentWithCaptionMessage) */
export function viewOnceWrapperType(message) {
  if (!message || typeof message !== 'object') return null;
  let current = message;
  for (let depth = 0; depth < 4; depth += 1) {
    if (!current || typeof current !== 'object') return null;
    for (const key of VIEW_ONCE_TYPES) {
      if (current[key] && typeof current[key] === 'object' && current[key].message) return key;
    }
    const next = current.ephemeralMessage?.message || current.documentWithCaptionMessage?.message;
    if (!next || typeof next !== 'object') return null;
    current = next;
  }
  return null;
}

/**
 * يفكّ أغلفة «العرض مرة واحدة» (وحتى ephemeralMessage/documentWithCaptionMessage
 * والتداخل بينها) ويرجع الرسالة الداخلية. لو لم تكن مغلّفة يرجع الرسالة نفسها.
 */
export function unwrapViewOnce(message) {
  let current = message;
  for (let depth = 0; depth < 6; depth += 1) {
    if (!current || typeof current !== 'object') break;
    let next = null;
    for (const key of [...VIEW_ONCE_TYPES, ...EXTRA_WRAPPER_TYPES]) {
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

/** نوع الوسائط الذي تتوقعه downloadContentFromMessage (image/video/audio/sticker/document) */
export function downloadTypeOf(mediaKey) {
  const raw = String(mediaKey || '').replace(/Message$/, '');
  if (raw === 'ptv') return 'video';
  return raw || 'image';
}

/** هل القيمة فارغة؟ يشمل Buffer/Uint8Array الفارغ والنص الفارغ */
function isEmptyValue(value) {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return value.length === 0;
  return false;
}

/** يفحص بيانات الوسائط: رابط، مسار مباشر، ومفتاح تشفير mediaKey صالح */
export function inspectMedia(media) {
  const obj = media && typeof media === 'object' ? media : null;
  const hasUrl = !isEmptyValue(obj?.url);
  const hasDirectPath = !isEmptyValue(obj?.directPath);
  const hasKeyProp = Boolean(obj && Object.prototype.hasOwnProperty.call(obj, 'mediaKey'));
  const hasMediaKey = !isEmptyValue(obj?.mediaKey);
  return {
    hasUrl,
    hasDirectPath,
    hasLocator: hasUrl || hasDirectPath,
    hasKeyProp,
    hasMediaKey,
    emptyMediaKey: hasKeyProp && !hasMediaKey
  };
}

/**
 * مشكلة تمنع التنزيل نهائيًا في بيانات الوسائط (بدون مفتاح تشفير صالح لا يمكن
 * فك الملف ولا طلب إعادة رفعه). ترجع null لو الوسائط قابلة للمحاولة.
 * قيم المشكلة: invalid_target | no_media | empty_media_key | missing_media_key
 */
export function mediaProblem(target) {
  if (!target || typeof target !== 'object') return 'invalid_target';
  const media = target.media;
  if (!media || typeof media !== 'object') return 'no_media';
  const state = inspectMedia(media);
  if (state.hasMediaKey) return null;
  return state.emptyMediaKey ? 'empty_media_key' : 'missing_media_key';
}

/** هل الوسائط بلا رابط/مسار وتحتاج طلب إعادة رفع أولًا؟ */
export function mediaNeedsFreshLocator(target) {
  const media = target?.media;
  if (!media || typeof media !== 'object') return true;
  const state = inspectMedia(media);
  return !state.hasLocator;
}

/**
 * هل الرسالة فقدت ما يكفي لتنزيل وسائطها؟ (مفتاح وسائط فارغ/مفقود أو بلا وسائط)
 * تُستخدم لرسالة «العرض مرة واحدة» التي انتهت صلاحيتها أو فُتحت سابقًا.
 */
export function mediaLooksExpired(target) {
  return Boolean(mediaProblem(target));
}

/** وصف مختصر آمن للهدف للسجلات (بلا روابط كاملة) */
export function describeTarget(target) {
  if (!target || typeof target !== 'object') return null;
  const media = target.media && typeof target.media === 'object' ? target.media : null;
  const state = inspectMedia(media);
  let host = null;
  if (state.hasUrl && typeof media.url === 'string') {
    try {
      host = new URL(media.url).host;
    } catch {
      host = 'invalid-url';
    }
  }
  return {
    viewOnce: Boolean(target.viewOnce),
    mediaKey: target.mediaKey || null,
    kind: target.kind || null,
    fromMe: Boolean(target.key?.fromMe),
    hasParticipant: Boolean(target.key?.participant),
    hasUrl: state.hasUrl,
    host,
    hasDirectPath: state.hasDirectPath,
    hasMediaKey: state.hasMediaKey,
    emptyMediaKey: state.emptyMediaKey,
    fileLength: media?.fileLength ? String(media.fileLength) : null
  };
}

/**
 * يبني هدف تنزيل الوسائط للرسالة المردود عليها بمفتاحها الأصلي:
 * id وparticipant وremoteJid من الرسالة المردود عليها نفسها (من contextInfo)،
 * لا من رسالة الأمر. يُبقي الرسالة الأصلية بغلافها إن كانت «عرض مرة واحدة».
 * عند الرد على رسالة البوت نفسه (fromMe) يُحذف participant لأن مفاتيح
 * رسائلنا المرسلة لا تحمل participant، وطلب إعادة الرفع (rmr) يحتاجه مضبوطًا.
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
    ...(!fromMe && quotedParticipant ? { participant: String(quotedParticipant) } : {}),
    fromMe: Boolean(fromMe)
  };
  return {
    key,
    message: quotedMessage,
    inner,
    mediaKey,
    kind: MEDIA_KINDS[mediaKey],
    media,
    viewOnce: isViewOnceWrapper(quotedMessage)
  };
}

/**
 * يبني هدف تنزيل لوسائط الرسالة الواردة نفسها (مثل الحفظ التلقائي أو الالتقاط عند الوصول).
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
    kind: MEDIA_KINDS[mediaKey],
    media,
    viewOnce: isViewOnceWrapper(message)
  };
}

/**
 * يختار أفضل نسخة من الرسالة المردود عليها: الاقتباس القادم من واتساب أو
 * النسخة الأصلية التي وصلت للبوت عند نزول الرسالة. واتساب أحيانًا يرسل
 * الاقتباس بمفتاح mediaKey فارغ بعد تحديثه، بينما الأصل ما زال كاملًا.
 */
export function chooseQuotedMediaMessage(quotedMessage, originalMessage) {
  const q = quotedMessage && typeof quotedMessage === 'object' ? quotedMessage : null;
  const o = originalMessage && typeof originalMessage === 'object' ? originalMessage : null;
  if (!o) return q;
  if (!q) return o;
  const qTarget = buildQuotedMediaTarget({ jid: 'x@s.whatsapp.net', quotedMessage: q, quotedId: 'x' });
  const oTarget = buildQuotedMediaTarget({ jid: 'x@s.whatsapp.net', quotedMessage: o, quotedId: 'x' });
  if (!oTarget) return q;
  if (!qTarget) return o;
  const qState = inspectMedia(qTarget.media);
  const oState = inspectMedia(oTarget.media);
  // الأصل فيه مفتاح صالح والاقتباس ناقص/فارغ → استخدم الأصل (وسائط + غلافه)
  if (!qState.hasMediaKey && oState.hasMediaKey) return o;
  // الاقتباس سليم ↔ استخدمه، وإلا فالأصل أولى
  if (qState.hasMediaKey && qState.hasLocator) return q;
  if (oState.hasMediaKey) return o;
  return q;
}

/**
 * مخزن مؤقت صغير لوسائط «العرض مرة واحدة» تُلتقط لحظة وصول الرسالة، حتى
 * يعمل `.شوف` لاحقًا حتى لو جاء الاقتباس ناقصًا. يحتفظ بآخر عدد محدود فقط.
 */
export class ViewOnceCache {
  constructor({ maxEntries = 20, maxTotalBytes = 30 * 1024 * 1024, ttlMs = 12 * 60 * 60 * 1000, now = () => Date.now() } = {}) {
    this.maxEntries = Math.max(1, Number(maxEntries) || 20);
    this.maxTotalBytes = Math.max(1024, Number(maxTotalBytes) || 30 * 1024 * 1024);
    this.ttlMs = Math.max(0, Number(ttlMs) || 0);
    this.now = typeof now === 'function' ? now : () => Date.now();
    this.entries = new Map();
  }

  _expired(entry) {
    return this.ttlMs > 0 && entry && this.now() - entry.at > this.ttlMs;
  }

  _totalBytes() {
    let total = 0;
    for (const entry of this.entries.values()) total += entry?.buffer?.length || 0;
    return total;
  }

  _prune(now = this.now()) {
    for (const [id, entry] of this.entries) {
      const expired = this.ttlMs > 0 && now - (entry?.at || 0) > this.ttlMs;
      if (expired) this.entries.delete(id);
    }
  }

  get(id) {
    if (!id) return null;
    const key = String(id);
    const entry = this.entries.get(key);
    if (!entry) return null;
    if (this._expired(entry)) {
      this.entries.delete(key);
      return null;
    }
    // إعادة الترتيب لتكون الأحدث في النهاية (حذف الأقدم عند الامتلاء)
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  set(id, entry) {
    if (!id || !entry) return null;
    const key = String(id);
    const value = {
      buffer: entry.buffer || null,
      kind: entry.kind || null,
      mimetype: entry.mimetype || '',
      caption: entry.caption || '',
      msgId: entry.msgId || key,
      at: Number(entry.at) || this.now()
    };
    if (this.entries.has(key)) this.entries.delete(key);
    this.entries.set(key, value);
    this._prune();
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      this.entries.delete(oldest);
    }
    while (this._totalBytes() > this.maxTotalBytes && this.entries.size > 1) {
      const oldest = this.entries.keys().next().value;
      if (oldest === key) break;
      this.entries.delete(oldest);
    }
    return value;
  }

  delete(id) {
    return this.entries.delete(String(id));
  }

  clear() {
    this.entries.clear();
  }

  get size() {
    this._prune();
    return this.entries.size;
  }
}
