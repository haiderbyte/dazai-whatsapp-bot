/**
 * ملف: src/lib/viewonce-runtime.js
 * الوظيفة: خدمة «العرض مرة واحدة» في وقت التشغيل:
 *   - تلتقط وسائط «العرض مرة واحدة» لحظة وصولها (ViewOnceCache) قبل أن
 *     يستهلكها واتساب أو يرسل اقتباسًا ناقصًا بمفتاح mediaKey فارغ.
 *   - تحتفظ بالرسالة الأصلية لكل عرض مرة واحدة (لمقارنتها مع اقتباس الرد).
 *   - تبني هدف التنزيل لردّ المستخدم: تستخدم النسخة الأصلية إن كان الاقتباس
 *     ناقصًا، وتضبط fromMe عند الرد على رسالة البوت نفسه (view once copy).
 *   - إضافة 1.10.4: الأساس صار أسلوب كود الإضافة الجاهز في بوتات Baileys
 *     (GataBot-MD وBot.medo): أخذ المحتوى الداخلي
 *     (quoted.viewOnce ? quoted : quoted.mediaMessage?.imageMessage|videoMessage|audioMessage)
 *     وتنزيله مباشرة عبر downloadContentFromMessage(inner, type.split('/')[0])
 *     ثم إرجاع Buffer يُرسل كصورة/فيديو/صوت عادي. وبعدها مسارات احتياطية:
 *     downloadMediaMessage ← updateMediaMessage (media retry) ← إعادة توجيه
 *     الرسالة نفسها عبر forward. مع تسجيل مفاتيح الرسالة للتشخيص.
 */

import { downloadMediaMessage, downloadContentFromMessage } from './baileys.js';
import { jidUser } from './text.js';
import {
  extractViewOnceMedia,
  isViewOnceWrapper,
  unwrapViewOnce,
  buildOwnMediaTarget,
  buildQuotedMediaTarget,
  chooseQuotedMediaMessage,
  describeTarget,
  describeMediaKeys,
  resolveInnerMedia,
  downloadTypeOf,
  mediaCaption,
  mediaTypeOf,
  describeMessageShape,
  ViewOnceCache
} from './viewonce.js';
import { downloadTargetMedia, downloadInnerContent, shortStack } from './media-download.js';

/**
 * 1.11.5: يوحّد شكل عنصر messages.upsert: بعض المسارات تعطي الرسالة بمفتاحها
 * وcontentها (`message`)، وبعضها يكون المحتوى داخلها تحت `msg` أو `msg.message`.
 */
function normalizeUpsertMessage(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const inner = entry.msg && typeof entry.msg === 'object' ? entry.msg : null;
  const key = entry.key || inner?.key || null;
  let message = null;
  if (entry.message && typeof entry.message === 'object') message = entry.message;
  else if (inner?.message && typeof inner.message === 'object') message = inner.message;
  else if (inner && !inner.key && typeof inner === 'object') message = inner;
  if (!key?.id || !message) return null;
  const type = entry.type ?? inner?.type ?? null;
  return { key, message, type, raw: entry };
}

// 1.11.1: أنواع الوسائط التي نلتقطها لحظة وصول الرسالة (أي وسائط، من رقم المالك أيضًا)
export const CAPTURE_KINDS = Object.freeze(['image', 'video', 'audio', 'sticker', 'document']);

const DEFAULT_MIME = Object.freeze({
  image: 'image/jpeg',
  video: 'video/mp4',
  audio: 'audio/ogg',
  sticker: 'image/webp',
  document: 'application/pdf'
});

function sameJidUser(a, b) {
  const ua = jidUser(a);
  const ub = jidUser(b);
  return Boolean(ua && ub && ua === ub);
}

export class ViewOnceVault {
  constructor({
    sock = null,
    cfg = {},
    logger = null,
    downloadContent = downloadContentFromMessage,
    downloadMedia = downloadMediaMessage
  } = {}) {
    this.sock = sock;
    this.cfg = cfg;
    this.logger = logger;
    this.downloadContent = downloadContent;
    this.downloadMedia = downloadMedia;
    this.cache = new ViewOnceCache({
      maxEntries: 20,
      maxTotalBytes: 30 * 1024 * 1024,
      ttlMs: 12 * 60 * 60 * 1000
    });
    // 1.10.9: مخزن قصير لوسائط الرسائل العادية (صور/فيديو/صوت/ملصقات) حتى يعمل
    // الرد عليها بـ `.شوف`/`.احفظ` ولو جاء الاقتباس بلا مفتاح وسائط.
    // 1.11.1: صار 15 دقيقة و100 نسخة (بطلب المالك) بدل 10 دقائق و50.
    this.mediaCache = new ViewOnceCache({
      maxEntries: 100,
      maxTotalBytes: 60 * 1024 * 1024,
      ttlMs: 15 * 60 * 1000
    });
    this.aliases = new Map();
    this.originals = new Map();
    this.pending = new Set();
    // 1.11.3: وقت بدء الالتقاط (لتمييز الرسائل التي وصلت قبل تشغيل النسخة الجديدة)
    this.startedAt = Date.now();
    // 1.11.3: سجل كل الرسائل التي مرّت على onUpsert (المعرّف ← الحالة) للتشخيص
    this.seen = new Map();
    this.mediaSeen = 0;
  }

  /** 1.11.3: يسجّل معرّفات الرسالة في سجل «شوهدت» مع حالة الالتقاط */
  _rememberSeen(ids, patch = {}) {
    const now = Date.now();
    for (const raw of ids || []) {
      const id = typeof raw === 'string' ? raw.trim() : '';
      if (!id) continue;
      const prev = this.seen.get(id) || { id, firstAt: now, kind: null, fromMe: false, status: 'seen', reason: null, shape: null, type: null };
      // 1.11.5: لا نطمس التقاطًا ناجحًا/جاريًا بحالة no_media لرسالة أخرى تشير لنفس المعرّف
      if (patch.status === 'no_media' && (prev.status === 'captured' || prev.status === 'pending')) continue;
      this.seen.set(id, { ...prev, ...patch, updatedAt: now });
    }
    while (this.seen.size > 1000) this.seen.delete(this.seen.keys().next().value);
  }

  /** 1.11.3: هل شاهد onUpsert هذا المعرّف (أو alias له)؟ */
  seenInfo(id) {
    if (!id) return null;
    const key = String(id);
    const direct = this.seen.get(key);
    if (direct) return { ...direct };
    const alias = this.aliases.get(key);
    if (alias && this.seen.has(alias)) return { ...this.seen.get(alias) };
    return null;
  }

  /** 1.11.3: آخر 5 مفاتيح محفوظة في المخزنين (للتشخيص) */
  recentKeys(limit = 5) {
    const keys = [...this.cache.entries.keys(), ...this.mediaCache.entries.keys()];
    return keys.slice(-Math.max(1, Number(limit) || 5));
  }

  /** 1.11.3: حالة المخزن كاملة تُطبع للمالك في رسالة الفشل */
  describeState(quotedId = null) {
    return {
      startedAt: this.startedAt,
      uptimeMs: Date.now() - this.startedAt,
      size: this.cache.size + this.mediaCache.size,
      viewOnceSize: this.cache.size,
      mediaSize: this.mediaCache.size,
      keys: this.recentKeys(5),
      mediaSeen: this.mediaSeen,
      seen: this.seenInfo(quotedId)
    };
  }

  attachSock(sock) {
    this.sock = sock;
  }

  rememberOriginal(jid, idOrIds, message) {
    if (!jid || !message) return;
    const ids = (Array.isArray(idOrIds) ? idOrIds : [idOrIds])
      .map((v) => (typeof v === 'string' ? v.trim() : ''))
      .filter(Boolean);
    if (!ids.length) return;
    ids.forEach((id, index) => {
      const key = `${jid}:${id}`;
      // المُعرّف الأساسي (msg.key.id) يُحدَّث دائمًا؛ أما alias الـ stanzaId فلا
      // يطمس رسالة أقدم محفوظة تحته.
      if (index > 0 && this.originals.has(key)) return;
      if (this.originals.has(key)) this.originals.delete(key);
      this.originals.set(key, message);
    });
    while (this.originals.size > 600) {
      this.originals.delete(this.originals.keys().next().value);
    }
  }

  /** يُجمِّع معرّفات الرسالة: key.id وأي stanzaId يخصّها في contextInfo أو messageContextInfo (بلا quotedMessage) */
  _messageIds(msg) {
    const ids = new Set();
    const add = (v) => {
      if (typeof v === 'string' && v.trim()) ids.add(v.trim());
    };
    const key = msg?.key || msg?.msg?.key || null;
    const content = msg?.message || msg?.msg?.message || null;
    add(key?.id);
    const seen = new Set();
    const walk = (node, depth) => {
      if (!node || typeof node !== 'object' || depth > 6 || seen.has(node)) return;
      seen.add(node);
      const ctx = node.contextInfo && typeof node.contextInfo === 'object' ? node.contextInfo : null;
      // 1.11.5: stanzaId في contextInfo يعرّف هذه الرسالة فقط لو ما كان سياق اقتباس
      // لرسالة أخرى (quotedMessage) — رسالة الرد نفسه (مثل .شوف) لا يجوز أن تمسح
      // حالة الصورة المردود عليها.
      if (ctx && !ctx.quotedMessage && typeof ctx.stanzaId === 'string') add(ctx.stanzaId);
      const mctx = node.messageContextInfo && typeof node.messageContextInfo === 'object' ? node.messageContextInfo : null;
      if (mctx && !mctx.quotedMessage && typeof mctx.stanzaId === 'string') add(mctx.stanzaId);
      if (!node.quotedMessage && typeof node.stanzaId === 'string') add(node.stanzaId);
      for (const k of Object.keys(node)) {
        if (k === 'quotedMessage' || k === 'mentionedJid' || k === 'contextInfo' || k === 'messageContextInfo') continue;
        const val = node[k];
        if (!val || typeof val !== 'object' || Array.isArray(val) || Buffer.isBuffer(val) || val instanceof Uint8Array) continue;
        walk(val, depth + 1);
      }
    };
    walk(content, 0);
    return [...ids];
  }

  _linkAliases(ids, primaryId) {
    if (!primaryId) return;
    for (const id of ids || []) {
      if (!id || id === primaryId) continue;
      if (this.aliases.has(id)) this.aliases.delete(id);
      this.aliases.set(id, primaryId);
    }
    while (this.aliases.size > 1000) {
      this.aliases.delete(this.aliases.keys().next().value);
    }
  }

  getOriginal(jid, id) {
    if (!id) return null;
    if (jid) {
      const hit = this.originals.get(`${jid}:${id}`);
      if (hit) return hit;
    }
    // احتياطي: ابحث بـ id وحده (اختلاف صيغة JID بين LID ورقم الهاتف نادر لكنه ممكن)
    for (const [key, value] of this.originals) {
      if (key.endsWith(`:${id}`)) return value;
    }
    return null;
  }

  getCaptured(id) {
    if (!id) return null;
    const key = String(id);
    const alias = this.aliases.get(key);
    const hit = this.cache.get(key) || this.mediaCache.get(key);
    if (hit) return hit;
    if (alias) return this.cache.get(alias) || this.mediaCache.get(alias);
    return null;
  }

  /** مستمع messages.upsert: يلتقط فورًا كل رسالة فيها وسائط مهما كان نوع الحدث أو fromMe أو شكل الغلاف */
  async onUpsert({ messages = [], type: upsertType = null } = {}) {
    const jobs = [];
    for (const entry of messages || []) {
      const normalized = normalizeUpsertMessage(entry);
      if (!normalized) continue;
      const { key, message } = normalized;
      const type = normalized.type ?? upsertType ?? null;
      const jid = key.remoteJid;
      if (!jid || jid === 'status@broadcast' || jid.endsWith('@broadcast')) continue;
      const ids = this._messageIds(normalized);
      const fromMe = Boolean(key.fromMe);
      // 1.11.5: نسجّل شكل الرسالة الخام (المفاتيح بعمق مستويين) ونوع الـ upsert
      // في التشخيص، حتى نعرف بالضبط أي غلاف جاءت به الوسائط لو فشل الالتقاط.
      const shape = describeMessageShape(message);
      // 1.11.3: نسجّل كل رسالة مرّت على الالتقاط حتى نقدر نقول في التشخيص:
      // هل onUpsert شاف الـ stanzaId المردود عليه ولا لا؟
      this._rememberSeen(ids, { fromMe, status: 'seen', reason: null, kind: null, shape, type });
      if (isViewOnceWrapper(message)) {
        const info = extractViewOnceMedia(message);
        if (!info) {
          this._rememberSeen(ids, { kind: null, status: 'no_media', reason: 'viewonce_without_media', shape, type });
          continue;
        }
        this.mediaSeen += 1;
        this._rememberSeen(ids, { kind: info.kind, status: 'pending', reason: null, shape, type });
        this.rememberOriginal(jid, ids, message);
        this._linkAliases(ids, key.id);
        jobs.push(this._captureSafely(normalized, 'viewonce'));
        continue;
      }
      // 1.11.3: أي وسائط — صورة/فيديو/صوت/ملصق/مستند/ptv — تُلتقط لحظة وصولها
      // من أي مرسل ومن fromMe، وبلا اعتماد على نوع messages.upsert.
      // 1.11.5: resolveInnerMedia يبحث الآن في أي عمق داخل الرسالة.
      const info = resolveInnerMedia(message);
      if (info && CAPTURE_KINDS.includes(info.kind)) {
        this.mediaSeen += 1;
        this._rememberSeen(ids, { kind: info.kind, status: 'pending', reason: null, shape, type });
        this.rememberOriginal(jid, ids, message);
        this._linkAliases(ids, key.id);
        jobs.push(this._captureSafely(normalized, 'ordinary'));
      } else {
        this._rememberSeen(ids, { status: 'no_media', reason: info ? `kind_${info.kind}` : 'no_media_in_shape', shape, type });
      }
    }
    if (jobs.length) await Promise.allSettled(jobs);
  }

  async _captureSafely(msg, kind) {
    const id = msg?.key?.id;
    if (!id) return null;
    const ids = this._messageIds(msg);
    const pendingKey = `${kind}:${id}`;
    if (this.pending.has(pendingKey)) return null;
    const already = this.getCaptured(id);
    if (already?.buffer) {
      this._rememberSeen(ids, { status: 'captured', reason: null });
      return already;
    }
    this.pending.add(pendingKey);
    try {
      const entry = kind === 'ordinary' ? await this.captureOrdinary(msg) : await this.captureMessage(msg);
      if (entry) {
        this._rememberSeen(ids, { status: 'captured', reason: null, kind: entry.kind || null });
        this.logger?.debug?.({ msgId: id, kind, fromMe: Boolean(msg.key.fromMe) }, 'اكتمل التقاط الوسائط');
      } else {
        const current = this.seenInfo(id);
        if (!current || current.status === 'pending') {
          this._rememberSeen(ids, { status: 'failed', reason: 'capture_returned_empty' });
        }
      }
      return entry;
    } catch (err) {
      this._rememberSeen(ids, { status: 'failed', reason: `exception: ${String(err?.message || err).slice(0, 120)}` });
      this.logger?.warn?.({ err: err?.message, msgId: id, kind }, 'فشل التقاط وسائط الرسالة');
      return null;
    } finally {
      this.pending.delete(pendingKey);
    }
  }

  /**
   * تنزيل مباشر من المحتوى الداخلي عبر downloadContentFromMessage(inner, type)
   * — أسلوب GataBot-MD/Bot.medo (أساس 1.10.4).
   */
  async _downloadInner(source, { timeoutMs = 20000 } = {}) {
    const info = resolveInnerMedia(source);
    const keys = describeMediaKeys(source);
    if (!info) {
      this.logger?.debug?.({ keys }, 'لا يوجد محتوى وسائط داخلي صالح للتنزيل');
      return { buffer: null, tooBig: false, error: 'invalid', reason: 'no_media', details: ['no inner media'], source: null, info: null };
    }
    this.logger?.debug?.({ keys }, 'محاولة تنزيل وسائط «العرض مرة واحدة» عبر downloadContentFromMessage');
    const budget = Math.max(1, Number(timeoutMs) || 20000);
    const res = await downloadInnerContent({
      inner: info.inner,
      media: info.media,
      type: info.type,
      maxBytes: this.cfg?.limits?.maxMediaBytes ?? Infinity,
      timeoutMs: budget,
      streamTimeoutMs: budget,
      downloadContent:
        typeof this.downloadContent === 'function'
          ? (media, type) => this.downloadContent(media, type, {})
          : null,
      logger: this.logger
    });
    return { ...res, info };
  }

  /** ينزّل وسائط رسالة «عرض مرة واحدة» الواردة ويحفظها في المخزن المؤقت */
  async captureMessage(msg) {
    const jid = msg?.key?.remoteJid;
    if (!msg?.message || !msg?.key?.id || !jid) return null;
    if (jid === 'status@broadcast' || jid.endsWith('@broadcast')) return null;
    const info = extractViewOnceMedia(msg.message);
    if (!info) return null;
    const ids = this._messageIds(msg);
    this.rememberOriginal(jid, ids, msg.message);
    this._linkAliases(ids, msg.key.id);
    const existing = this.getCaptured(msg.key.id);
    if (existing?.buffer) return existing;

    // 1) الأساس: تنزيل المحتوى الداخلي مباشرة (أسلوب المستودعات)
    let dl = await this._downloadInner(msg.message, { timeoutMs: 20000 });
    // 2) احتياطي: مسار downloadMediaMessage ثم إعادة الرفع
    if (!dl?.buffer) {
      const target = buildOwnMediaTarget(msg);
      dl = await this._downloadTarget(target, { timeoutMs: 20000, contentTimeoutMs: 20000 });
    }
    if (!dl?.buffer) {
      this.logger?.warn?.(
        { msgId: msg.key.id, keys: describeMediaKeys(msg.message), reason: dl?.reason, details: dl?.details },
        'فشل التقاط وسائط عرض مرة واحدة'
      );
      this._rememberSeen(ids, { status: 'failed', reason: dl?.reason || 'download_failed' });
      return null;
    }
    const entry = {
      buffer: dl.buffer,
      kind: info.kind,
      mimetype: String(info.media?.mimetype || '').toLowerCase(),
      caption: mediaCaption(msg.message),
      msgId: msg.key.id,
      at: Date.now()
    };
    this.cache.set(msg.key.id, entry);
    this._linkAliases(ids, msg.key.id);
    this.logger?.debug?.(
      { msgId: msg.key.id, fromMe: Boolean(msg.key.fromMe), kind: info.kind, size: dl.buffer.length, source: dl.source },
      'التُقطت وسائط عرض مرة واحدة'
    );
    return entry;
  }

  /**
   * 1.10.9: التقاط وسائط الرسائل العادية (بلا غلاف عرض مرة واحدة) في المخزن القصير.
   * 1.11.1: يلتقط أي وسائط — صورة/فيديو/صوت/ملصق — لا الصور فقط، ويحفظها
   * بالمعرّف وstanzaId (عبر aliases) مع مهلة 15 دقيقة وحد 100 نسخة.
   */
  async captureOrdinary(msg) {
    const jid = msg?.key?.remoteJid;
    if (!msg?.message || !msg?.key?.id || !jid) return null;
    if (jid === 'status@broadcast' || jid.endsWith('@broadcast')) return null;
    if (isViewOnceWrapper(msg.message)) return null;
    const info = resolveInnerMedia(msg.message);
    if (!info || !CAPTURE_KINDS.includes(info.kind)) return null;
    const ids = this._messageIds(msg);
    this.rememberOriginal(jid, ids, msg.message);
    this._linkAliases(ids, msg.key.id);
    const existing = this.getCaptured(msg.key.id);
    if (existing?.buffer) return existing;
    let dl = await this._downloadInner(msg.message, { timeoutMs: 15000 });
    if (!dl?.buffer) {
      dl = await this._downloadTarget(buildOwnMediaTarget(msg), { timeoutMs: 15000, contentTimeoutMs: 15000 });
    }
    if (!dl?.buffer) {
      this.logger?.debug?.({ msgId: msg.key.id, kind: info.kind, reason: dl?.reason }, 'تعذّر التقاط وسائط الرسالة');
      this._rememberSeen(ids, { status: 'failed', reason: dl?.reason || 'download_failed' });
      return null;
    }
    const entry = {
      buffer: dl.buffer,
      kind: info.kind,
      mimetype: String(info.mimetype || info.media?.mimetype || DEFAULT_MIME[info.kind] || 'image/jpeg').toLowerCase(),
      caption: info.caption || '',
      msgId: msg.key.id,
      at: Date.now()
    };
    this.mediaCache.set(msg.key.id, entry);
    this._linkAliases(ids, msg.key.id);
    this.logger?.debug?.(
      { msgId: msg.key.id, fromMe: Boolean(msg.key.fromMe), kind: info.kind, size: dl.buffer.length },
      'التُقطت وسائط الرسالة'
    );
    return entry;
  }

  /** هل الرد على رسالة البوت نفسه؟ (رقم البوت أو LID أو رسالة أرسلها البوت) */
  isQuotedFromMe(ctx = {}) {
    const botIds = [this.sock?.user?.id, this.sock?.user?.lid, this.sock?.user?.jid].filter(Boolean);
    if (ctx.quotedParticipant && botIds.some((id) => sameJidUser(ctx.quotedParticipant, id))) return true;
    if (ctx.quotedId && ctx.outbound?.isOwnMessage?.(ctx.quotedId)) return true;
    return false;
  }

  /** يختار الرسالة المردود عليها: الاقتباس أو الأصل الكامل المحفوظ */
  _chooseReplyMessage(ctx = {}) {
    const original = this.getOriginal(ctx.jid, ctx.quotedId);
    return chooseQuotedMediaMessage(ctx.quotedRaw || ctx.quoted, original);
  }

  /** يبني هدف التنزيل لرسالة مردود عليها (يستخدم الأصل إن كان الاقتباس ناقصًا) */
  buildReplyTarget(ctx = {}) {
    const quotedMessage = this._chooseReplyMessage(ctx);
    return buildQuotedMediaTarget({
      jid: ctx.jid,
      quotedMessage,
      quotedId: ctx.quotedId,
      quotedParticipant: ctx.quotedParticipant,
      fromMe: this.isQuotedFromMe(ctx)
    });
  }

  /**
   * ينزّل وسائط الرسالة المردود عليها لأمر `.شوف`/`.احفظ`.
   * 1.10.6: ميزانية زمنية كلية للتنزيل (viewOnceReplyBudgetMs، افتراضي 25 ثانية)
   *         ولا يرمي استثناء أبدًا — يرجع كائن نتيجة فيه buffer=null وسبب الفشل
   *         حتى يرد الأمر دائمًا بالنص بدل ما يسكت أو يعلّق.
   */
  async downloadForReply(ctx = {}) {
    const startedAt = Date.now();
    const budgetMs = Math.max(200, Number(this.cfg?.limits?.viewOnceReplyBudgetMs) || 25000);
    const deadlineAt = startedAt + budgetMs;
    const left = () => deadlineAt - Date.now();
    const failed = (over = {}) => ({
      buffer: null,
      tooBig: false,
      error: 'failed',
      reason: 'download_failed',
      details: [],
      source: null,
      kind: mediaTypeOf(ctx.quoted) || null,
      mimetype: '',
      caption: '',
      ...over
    });
    try {
      const id = ctx.quotedId;
      if (id) {
        const captured = this.getCaptured(id);
        if (captured?.buffer) {
          return {
            buffer: captured.buffer,
            tooBig: false,
            error: null,
            reason: null,
            details: [],
            source: 'captured',
            kind: captured.kind || mediaTypeOf(ctx.quoted) || null,
            mimetype: captured.mimetype || '',
            caption: captured.caption || ''
          };
        }
      }
      const chosen = this._chooseReplyMessage(ctx);
      const innerInfo = resolveInnerMedia(chosen);
      const keys = describeMediaKeys(chosen || ctx.quotedRaw || ctx.quoted);
      this.logger?.debug?.({ quotedId: id, hasQuoted: Boolean(chosen), keys }, 'تشخيص اقتباس «العرض مرة واحدة»');

      // 1) الأساس (1.10.4): downloadContentFromMessage على المحتوى الداخلي
      if (innerInfo && left() > 500) {
        const direct = await this._downloadInner(chosen, { timeoutMs: Math.min(12000, Math.max(1000, left())) });
        if (direct?.buffer) {
          return {
            buffer: direct.buffer,
            tooBig: false,
            error: null,
            reason: null,
            details: direct.details || [],
            source: 'content',
            kind: innerInfo.kind,
            mimetype: innerInfo.mimetype,
            caption: innerInfo.caption
          };
        }
      }

      // 2) احتياطي: downloadMediaMessage ← إعادة الرفع (updateMediaMessage)
      const target = buildQuotedMediaTarget({
        jid: ctx.jid,
        quotedMessage: chosen,
        quotedId: ctx.quotedId,
        quotedParticipant: ctx.quotedParticipant,
        fromMe: this.isQuotedFromMe(ctx)
      });
      if (!target) {
        this.logger?.warn?.({ quotedId: id, hasQuoted: Boolean(chosen), keys }, 'تعذّر بناء هدف تنزيل الرسالة المردود عليها');
        const problem = innerInfo ? null : 'no_media';
        return {
          buffer: null,
          tooBig: false,
          error: problem ? 'failed' : 'expired',
          reason: problem || (keys.hasMediaKey ? 'download_failed' : keys.mediaKeyLength === 0 ? 'empty_media_key' : 'missing_media_key'),
          details: [],
          source: null,
          kind: mediaTypeOf(ctx.quoted) || innerInfo?.kind || null,
          mimetype: innerInfo?.mimetype || '',
          caption: innerInfo?.caption || ''
        };
      }
      if (left() <= 500) {
        return failed({
          error: 'expired',
          reason: 'timeout',
          details: ['deadline exceeded before fallback'],
          kind: target.kind || innerInfo?.kind || null,
          mimetype: innerInfo?.mimetype || ''
        });
      }
      const res = await this._downloadTarget(target, { deadlineAt });
      const fallbackChosen = target.inner || unwrapViewOnce(target.message);
      const finalInfo = resolveInnerMedia({ [target.mediaKey]: target.media }) || innerInfo;
      if (!res?.buffer) {
        this.logger?.warn?.(
          { quotedId: id, keys, target: describeTarget(target), reason: res?.reason, details: res?.details },
          'فشل تنزيل وسائط الرسالة المردود عليها بكل المسارات'
        );
      }
      return {
        ...res,
        kind: target.kind || finalInfo?.kind || mediaTypeOf(fallbackChosen),
        mimetype: finalInfo?.mimetype || String(target.media?.mimetype || '').toLowerCase(),
        caption: finalInfo?.caption || mediaCaption(fallbackChosen)
      };
    } catch (err) {
      this.logger?.warn?.({ err: err?.message, quotedId: ctx.quotedId }, 'استثناء أثناء تنزيل وسائط الرد');
      return failed({
        reason: 'exception',
        details: [`exception: ${String(err?.name || 'Error')}: ${String(err?.message || err)} | stack: ${shortStack(err)}`]
      });
    }
  }

  /**
   * احتياطي (1.10.4) — لم يعد يُستدعى من رد `.شوف` منذ 1.10.6 لأنه كان يُرسل بلا أي
   * نص رد عندما يقبل sock.sendMessage الإعادة التوجيه (فما يوصل للمستخدم شيء):
   * إعادة توجيه الرسالة المردود عليها نفسها عبر
   * `sock.sendMessage(jid, { forward: messageObj, force: true })` — بلا تنزيل.
   * ملاحظة: يعمل فقط لو المحتوى ما زال يحمل مفتاح mediaKey/رابطًا صالحين.
   */
  async forwardForReply(ctx = {}) {
    if (typeof this.sock?.sendMessage !== 'function') {
      return { ok: false, error: 'no_send' };
    }
    const jid = ctx.jid;
    const id = ctx.quotedId;
    const chosen = this._chooseReplyMessage(ctx);
    const info = resolveInnerMedia(chosen);
    if (!jid || !id || !info?.media) return { ok: false, error: 'no_media' };
    const cleanMedia = { ...info.media };
    delete cleanMedia.viewOnce;
    delete cleanMedia.contextInfo;
    const fromMe = this.isQuotedFromMe(ctx);
    const key = {
      remoteJid: jid,
      id: String(id),
      fromMe: Boolean(fromMe),
      ...(!fromMe && ctx.quotedParticipant ? { participant: String(ctx.quotedParticipant) } : {})
    };
    const messageObj = { key, message: { [info.mediaKey]: cleanMedia } };
    try {
      const sent = await this.sock.sendMessage(jid, { forward: messageObj, force: true });
      this.logger?.debug?.({ quotedId: id, kind: info.kind }, 'أُعيد توجيه وسائط العرض مرة واحدة كاحتياط');
      return { ok: true, message: sent, kind: info.kind, mimetype: info.mimetype, caption: info.caption };
    } catch (err) {
      this.logger?.warn?.({ err: err?.message, quotedId: id }, 'فشل احتياط إعادة التوجيه لوسائط العرض مرة واحدة');
      return { ok: false, error: String(err?.message || err) };
    }
  }

  async _downloadTarget(target, { timeoutMs, contentTimeoutMs, updateTimeoutMs, retryTimeoutMs, deadlineAt } = {}) {
    if (!target) {
      return { buffer: null, tooBig: false, error: 'invalid', reason: 'invalid_target', details: [], source: null };
    }
    const maxBytes = this.cfg?.limits?.maxMediaBytes ?? Infinity;
    const canUpdate = typeof this.sock?.updateMediaMessage === 'function';
    const downloadContent =
      typeof this.downloadContent === 'function'
        ? async ({ media, mediaKey }) => {
            const stream = await this.downloadContent(media, downloadTypeOf(mediaKey), {});
            const chunks = [];
            let total = 0;
            for await (const chunk of stream) {
              const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
              const remain = maxBytes - total;
              if (remain <= 0) break;
              if (buf.length > remain) {
                chunks.push(buf.subarray(0, remain));
                total += remain;
                break;
              }
              chunks.push(buf);
              total += buf.length;
            }
            return Buffer.concat(chunks);
          }
        : null;
    const res = await downloadTargetMedia({
      target,
      download: (waMessage) =>
        this.downloadMedia(
          waMessage,
          'buffer',
          {},
          {
            logger: this.logger,
            ...(canUpdate ? { reuploadRequest: this.sock.updateMediaMessage } : {})
          }
        ),
      downloadContent,
      updateMedia: canUpdate ? (waMessage) => this.sock.updateMediaMessage(waMessage) : null,
      maxBytes,
      ...(timeoutMs ? { timeoutMs } : {}),
      ...(contentTimeoutMs ? { contentTimeoutMs } : {}),
      ...(updateTimeoutMs ? { updateTimeoutMs } : {}),
      ...(retryTimeoutMs ? { retryTimeoutMs } : {}),
      ...(deadlineAt ? { deadlineAt } : {}),
      logger: this.logger
    });
    if (!res?.buffer) {
      this.logger?.warn?.(
        {
          error: res?.error,
          reason: res?.reason,
          details: res?.details,
          target: describeTarget(target)
        },
        'فشل تنزيل وسائط الرسالة'
      );
    }
    return res;
  }
}
