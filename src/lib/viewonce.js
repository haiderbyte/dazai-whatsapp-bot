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
const EXTRA_WRAPPER_TYPES = Object.freeze(['ephemeralMessage', 'documentWithCaptionMessage', 'deviceSentMessage']);

/** 1.11.5: مفاتيح لا ننزل داخلها في البحث العميق — سياق الرد (اقتباس رسالة أخرى) والإشارات */
const DEEP_SKIP_KEYS = Object.freeze(['contextInfo', 'quotedMessage', 'mentionedJid', 'messageContextInfo']);

/** مفاتيح الوسائط التي نبحث عنها في أي عمق داخل الرسالة */
const MEDIA_FIELDS = Object.freeze(['imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage', 'documentMessage', 'ptvMessage']);

/** 1.11.5: يبحث عن أي غلاف (viewOnce/ephemeral/…) في أي عمق ويتجاهل سياق الاقتباس */
function findWrapperDeep(node, wrapperKeys, maxDepth = 8) {
  const seen = new Set();
  const walk = (cur, depth) => {
    if (!cur || typeof cur !== 'object' || depth > maxDepth || seen.has(cur)) return null;
    seen.add(cur);
    for (const key of wrapperKeys) {
      const val = cur[key];
      if (val && typeof val === 'object' && val.message && typeof val.message === 'object') {
        return { key, wrapper: val };
      }
    }
    for (const key of Object.keys(cur)) {
      if (DEEP_SKIP_KEYS.includes(key) || wrapperKeys.includes(key)) continue;
      const val = cur[key];
      if (!val || typeof val !== 'object' || Array.isArray(val) || Buffer.isBuffer(val) || val instanceof Uint8Array) continue;
      const hit = walk(val, depth + 1);
      if (hit) return hit;
    }
    return null;
  };
  return walk(node, 0);
}

/**
 * 1.11.5: يبحث عن أول وسائط (صورة/فيديو/صوت/ملصق/مستند) في أي عمق داخل الرسالة
 * مهما كان شكل الغلاف (ephemeral/viewOnce/deviceSent/أي غلاف آخر)، ويتجاهل
 * contextInfo.quotedMessage حتى لا نلتقط صورة مقتبسة داخل رد.
 * @returns {{ mediaKey: string, media: object, container: object, path: string[] } | null}
 */
export function findMediaDeep(message, { maxDepth = 8 } = {}) {
  if (!message || typeof message !== 'object') return null;
  const seen = new Set();
  const walk = (node, depth, path) => {
    if (!node || typeof node !== 'object' || depth > maxDepth || seen.has(node)) return null;
    seen.add(node);
    for (const mediaKey of MEDIA_FIELDS) {
      const media = node[mediaKey];
      if (media && typeof media === 'object') {
        return { mediaKey, media, container: node, path };
      }
    }
    for (const key of Object.keys(node)) {
      if (DEEP_SKIP_KEYS.includes(key) || MEDIA_FIELDS.includes(key)) continue;
      const val = node[key];
      if (!val || typeof val !== 'object' || Array.isArray(val) || Buffer.isBuffer(val) || val instanceof Uint8Array) continue;
      const hit = walk(val, depth + 1, [...path, key]);
      if (hit) return hit;
    }
    return null;
  };
  return walk(message, 0, []);
}

/**
 * 1.11.5: وصف مختصر لشكل الرسالة الخام للتشخيص: مفاتيح msg.message ومفاتيح
 * الأغلفة الداخلية (ephemeralMessage/viewOnceMessageV2/documentWithCaptionMessage…) بعمق مستويين.
 */
export function describeMessageShape(content, { maxDepth = 2 } = {}) {
  if (!content || typeof content !== 'object') return 'none';
  const paths = [];
  const isLeafValue = (val) =>
    !val || typeof val !== 'object' || Buffer.isBuffer(val) || val instanceof Uint8Array || Array.isArray(val);
  const walk = (node, depth, prefix) => {
    if (!node || typeof node !== 'object' || depth > maxDepth || paths.length >= 40) return;
    let keys = [];
    try {
      keys = Object.keys(node);
    } catch {
      return;
    }
    for (const key of keys.slice(0, 12)) {
      if (paths.length >= 40) return;
      const path = prefix ? `${prefix}.${key}` : key;
      paths.push(path);
      if (DEEP_SKIP_KEYS.includes(key) || MEDIA_FIELDS.includes(key)) continue;
      const val = node[key];
      if (isLeafValue(val) || depth >= maxDepth) continue;
      walk(val, depth + 1, path);
    }
  };
  walk(content, 0, '');
  return paths.length ? paths.join(', ') : 'none';
}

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

/** اسم غلاف «العرض مرة واحدة» إن وُجد (يتجاوز ephemeralMessage/documentWithCaptionMessage وحتى أي غلاف آخر — 1.11.5) */
export function viewOnceWrapperType(message) {
  if (!message || typeof message !== 'object') return null;
  const hit = findWrapperDeep(message, VIEW_ONCE_TYPES);
  return hit ? hit.key : null;
}

/**
 * يفكّ أغلفة «العرض مرة واحدة» (وحتى ephemeralMessage/documentWithCaptionMessage
 * والتداخل بينها) ويرجع الرسالة الداخلية. لو لم تكن مغلّفة يرجع الرسالة نفسها.
 */
export function unwrapViewOnce(message) {
  const allWrappers = [...VIEW_ONCE_TYPES, ...EXTRA_WRAPPER_TYPES];
  let current = message;
  for (let depth = 0; depth < 6; depth += 1) {
    if (!current || typeof current !== 'object') break;
    let next = null;
    for (const key of allWrappers) {
      if (current[key]?.message && typeof current[key].message === 'object') {
        next = current[key].message;
        break;
      }
    }
    if (!next) {
      // 1.11.5: غلاف غير معروف (أو أعمق من المستوى الأول) — نبحث عنه ونفكّه
      const hit = findWrapperDeep(current, allWrappers);
      if (hit?.wrapper?.message && typeof hit.wrapper.message === 'object') next = hit.wrapper.message;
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
  if (mediaKey && inner?.[mediaKey]) {
    return { kind: MEDIA_KINDS[mediaKey], mediaKey, media: inner[mediaKey], message: inner };
  }
  // 1.11.5: لو الغلاف معروف لكن الوسائط مغلّفة بمستوى إضافي — بحث عميق
  const deep = findMediaDeep(inner || message);
  if (deep) {
    return { kind: MEDIA_KINDS[deep.mediaKey], mediaKey: deep.mediaKey, media: deep.media, message: deep.container };
  }
  return null;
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
  let mediaKey = mediaKeyOf(inner);
  let media = mediaKey ? inner?.[mediaKey] : null;
  if (!mediaKey || !media) {
    const deep = findMediaDeep(quotedMessage);
    if (deep) {
      mediaKey = deep.mediaKey;
      media = deep.media;
    }
  }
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
  let mediaKey = mediaKeyOf(inner);
  let media = mediaKey ? inner?.[mediaKey] : null;
  if (!mediaKey || !media) {
    const deep = findMediaDeep(message);
    if (deep) {
      mediaKey = deep.mediaKey;
      media = deep.media;
    }
  }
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


/**
 * إضافة 1.10.4 (أسلوب كود الإضافة الجاهز المستخدم في بوتات Baileys):
 *   quoted.viewOnce ? quoted : quoted.mediaMessage?.imageMessage || videoMessage || audioMessage
 * ثم downloadContentFromMessage(inner, type.split('/')[0]).
 * هذه الدالة ترجع المحتوى الداخلي للوسائط من أي شكل اقتباس:
 *   - { viewOnceMessageV2: { message: { imageMessage } } } (اقتباس واتساب)
 *   - { imageMessage } أو { videoMessage } أو { audioMessage } مباشرة
 *   - { mediaMessage: { imageMessage } } (شكل كائنات الاقتباس في البوتات)
 *   - كائن وسائط مباشر فيه mimetype وmediaKey (حالة quoted.viewOnce ? quoted)
 * @returns {{ inner: object, media: object, mediaKey: string, kind: string, type: string, mimetype: string, caption: string, viewOnce: boolean } | null}
 */
export function resolveInnerMedia(source) {
  if (!source || typeof source !== 'object') return null;
  const candidates = [];
  const push = (obj) => {
    if (obj && typeof obj === 'object' && !candidates.includes(obj)) candidates.push(obj);
  };
  push(source);
  push(source.mediaMessage);
  push(unwrapViewOnce(source));
  if (source.mediaMessage) push(unwrapViewOnce(source.mediaMessage));
  if (source.viewOnce) push(source);

  const make = (inner, mediaKey, isViewOnce) => {
    const mimetype = String(inner?.mimetype || '').toLowerCase();
    const declared = MEDIA_KINDS[mediaKey] || 'image';
    // 1.11.1: الملصق يبقى «sticker» رغم أن mimetype الخاص به image/webp
    const kind = mediaKey === 'stickerMessage' ? 'sticker' : (kindFromMimetype(mimetype) || declared);
    // 1.11.3: المستند يُنزَّل بنوع document (لا application)، وptv فيديو
    const type = mediaKey === 'documentMessage' ? 'document' : mediaKey === 'ptvMessage' ? 'video' : mimetype ? mimetype.split('/')[0] : downloadTypeOf(mediaKey);
    return {
      inner,
      media: inner,
      mediaKey,
      kind,
      type,
      mimetype,
      caption: typeof inner?.caption === 'string' ? inner.caption.trim() : '',
      viewOnce: Boolean(isViewOnce)
    };
  };

  for (const cand of candidates) {
    for (const key of ['imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage', 'documentMessage', 'ptvMessage']) {
      const media = cand?.[key];
      if (media && typeof media === 'object') {
        return make(media, key, isViewOnceWrapper(source) || Boolean(source.viewOnce));
      }
    }
    // حالة quoted.viewOnce ? quoted: الكائن نفسه هو محتوى الوسائط
    if (isMediaContent(cand)) {
      const key = mediaKeyNameFor(cand);
      return make(cand, key, true);
    }
  }
  // 1.11.5: احتياطي أخير — أي وسائط في أي عمق داخل الرسالة (أغلفة غير معروفة/متداخلة)
  const deep = findMediaDeep(source);
  if (deep) {
    const nestedViewOnce = (deep.path || []).some((key) => VIEW_ONCE_TYPES.includes(key));
    return make(deep.media, deep.mediaKey, nestedViewOnce || isViewOnceWrapper(source) || Boolean(source.viewOnce));
  }
  return null;
}

/**
 * 1.11.6: هل في بيانات الوسائط ما يكفي فعلًا للتنزيل (مفتاح mediaKey + رابط/مسار)؟
 * الوسائط المرسلة من رقم المالك قد تصل كغلاف بـ imageMessage: {} بلا أي منهما.
 */
export function mediaHasPayload(media) {
  const state = inspectMedia(media);
  return state.hasMediaKey && state.hasLocator;
}

/** 1.11.6: هل الرسالة فيها وسائط لكن محتواها فاضٍ (بلا مفتاح ولا رابط)؟ */
export function hasEmptyMedia(message) {
  const info = resolveInnerMedia(message);
  if (!info) return false;
  return !mediaHasPayload(info.media);
}

/** هل هذا الكائن محتوى وسائط خام (فيه mimetype ومفتاح/رابط)؟ */
export function isMediaContent(obj) {
  if (!obj || typeof obj !== 'object') return false;
  if (typeof obj.mimetype !== 'string' || !obj.mimetype.includes('/')) return false;
  return Boolean(obj.mediaKey || obj.url || obj.directPath || obj.fileSha256 || obj.fileEncSha256);
}

/** اسم مفتاح الوسائط من mimetype أو من الحقول (لأهداف التنزيل) */
export function mediaKeyNameFor(media, fallback = 'imageMessage') {
  const kind = kindFromMimetype(String(media?.mimetype || '').toLowerCase());
  if (kind === 'video') return media?.ptv ? 'ptvMessage' : 'videoMessage';
  if (kind === 'audio') return 'audioMessage';
  if (kind === 'image') return 'imageMessage';
  return fallback;
}

/** نوع الوسائط المبسّط من mimetype: image | video | audio | null */
export function kindFromMimetype(mimetype) {
  const head = String(mimetype || '').split('/')[0].toLowerCase();
  if (head === 'image' || head === 'video' || head === 'audio') return head;
  return null;
}

/**
 * وصف تفصيلي لمفاتيح رسالة الوسائط للسجلات (تشخيص سبب فشل `.شوف`):
 * نوع الرسالة، المفاتيح الموجودة، طول mediaKey (بلا قيمته)، نوع mimetype،
 * وجود fileEncSha256/directPath وطولاهما presence فقط.
 */
export function describeMediaKeys(source) {
  const info = resolveInnerMedia(source);
  const media = info?.media || null;
  const keys = source && typeof source === 'object' ? Object.keys(source) : [];
  const mediaKeyBuf = media?.mediaKey;
  let mediaKeyLength = 0;
  if (typeof mediaKeyBuf === 'string') mediaKeyLength = mediaKeyBuf.length;
  else if (Buffer.isBuffer(mediaKeyBuf) || mediaKeyBuf instanceof Uint8Array) mediaKeyLength = mediaKeyBuf.length;
  let host = null;
  if (typeof media?.url === 'string' && media.url) {
    try {
      host = new URL(media.url).host;
    } catch {
      host = 'invalid-url';
    }
  }
  return {
    outerKeys: keys,
    messageType: info?.mediaKey || mediaKeyOf(source) || null,
    kind: info?.kind || null,
    type: info?.type || null,
    mimetype: info?.mimetype || null,
    viewOnce: Boolean(info?.viewOnce),
    keysPresent: media ? Object.keys(media).slice(0, 30) : [],
    hasMediaKey: mediaKeyLength > 0,
    mediaKeyLength,
    hasUrl: Boolean(media?.url),
    urlHost: host,
    hasDirectPath: Boolean(media?.directPath),
    directPathLength: typeof media?.directPath === 'string' ? media.directPath.length : 0,
    hasFileEncSha256: Boolean(media?.fileEncSha256),
    fileEncSha256Length: media?.fileEncSha256?.length || (typeof media?.fileEncSha256 === 'string' ? media.fileEncSha256.length : 0),
    hasFileSha256: Boolean(media?.fileSha256),
    hasFileLength: Boolean(media?.fileLength),
    captionLength: info?.caption?.length || 0
  };
}
