/**
 * ملف: src/lib/viewonce-runtime.js
 * الوظيفة: خدمة «العرض مرة واحدة» في وقت التشغيل:
 *   - تلتقط وسائط «العرض مرة واحدة» لحظة وصولها (ViewOnceCache) قبل أن
 *     يستهلكها واتساب أو يرسل اقتباسًا ناقصًا بمفتاح mediaKey فارغ.
 *   - تحتفظ بالرسالة الأصلية لكل عرض مرة واحدة (لمقارنتها مع اقتباس الرد).
 *   - تبني هدف التنزيل لردّ المستخدم: تستخدم النسخة الأصلية إن كان الاقتباس
 *     ناقصًا، وتضبط fromMe عند الرد على رسالة البوت نفسه (view once copy).
 *   - تنزّل بعدة مسارات (downloadMediaMessage ← downloadContentFromMessage
 *     المباشر بأسلوب GataBot-MD ← updateMediaMessage ثم إعادة التنزيل) وتسجّل
 *     سبب الفشل الدقيق (reason/details/target) في السجلات.
 */

import { downloadMediaMessage, downloadContentFromMessage } from './baileys.js';
import { jidUser } from './text.js';
import {
  extractViewOnceMedia,
  unwrapViewOnce,
  buildOwnMediaTarget,
  buildQuotedMediaTarget,
  chooseQuotedMediaMessage,
  describeTarget,
  downloadTypeOf,
  mediaCaption,
  mediaTypeOf,
  ViewOnceCache
} from './viewonce.js';
import { downloadTargetMedia } from './media-download.js';

function sameJidUser(a, b) {
  const ua = jidUser(a);
  const ub = jidUser(b);
  return Boolean(ua && ub && ua === ub);
}

export class ViewOnceVault {
  constructor({ sock = null, cfg = {}, logger = null } = {}) {
    this.sock = sock;
    this.cfg = cfg;
    this.logger = logger;
    this.cache = new ViewOnceCache({
      maxEntries: 20,
      maxTotalBytes: 30 * 1024 * 1024,
      ttlMs: 12 * 60 * 60 * 1000
    });
    this.originals = new Map();
    this.pending = new Set();
  }

  attachSock(sock) {
    this.sock = sock;
  }

  rememberOriginal(jid, id, message) {
    if (!jid || !id || !message) return;
    const key = `${jid}:${id}`;
    if (this.originals.has(key)) this.originals.delete(key);
    this.originals.set(key, message);
    while (this.originals.size > 300) {
      this.originals.delete(this.originals.keys().next().value);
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
    return id ? this.cache.get(id) : null;
  }

  /** مستمع messages.upsert: يبدأ الالتقاط دون تعطيل بقية المعالجة */
  async onUpsert({ messages = [], type } = {}) {
    if (type && type !== 'notify' && type !== 'append') return;
    for (const msg of messages || []) {
      if (!msg?.message || !msg?.key?.id) continue;
      const info = extractViewOnceMedia(msg.message);
      if (!info) continue;
      const jid = msg.key.remoteJid;
      if (jid && !jid.endsWith('@broadcast')) {
        this.rememberOriginal(jid, msg.key.id, msg.message);
      }
      if (msg.key.fromMe) continue;
      if (this.cache.get(msg.key.id) || this.pending.has(msg.key.id)) continue;
      this.pending.add(msg.key.id);
      this.captureMessage(msg)
        .catch((err) => this.logger?.warn?.({ err: err?.message, msgId: msg.key.id }, 'فشل التقاط عرض مرة واحدة'))
        .finally(() => this.pending.delete(msg.key.id));
    }
  }

  /** ينزّل وسائط رسالة «عرض مرة واحدة» الواردة ويحفظها في المخزن المؤقت */
  async captureMessage(msg) {
    const jid = msg?.key?.remoteJid;
    if (!msg?.message || !msg?.key?.id || !jid) return null;
    if (msg.key.fromMe) return null;
    if (jid === 'status@broadcast' || jid.endsWith('@broadcast')) return null;
    const info = extractViewOnceMedia(msg.message);
    if (!info) return null;
    this.rememberOriginal(jid, msg.key.id, msg.message);
    const existing = this.cache.get(msg.key.id);
    if (existing?.buffer) return existing;
    const target = buildOwnMediaTarget(msg);
    const dl = await this._downloadTarget(target, { timeoutMs: 20000, contentTimeoutMs: 20000 });
    if (!dl?.buffer) return null;
    const entry = {
      buffer: dl.buffer,
      kind: info.kind,
      mimetype: String(info.media?.mimetype || '').toLowerCase(),
      caption: mediaCaption(msg.message),
      msgId: msg.key.id,
      at: Date.now()
    };
    this.cache.set(msg.key.id, entry);
    this.logger?.debug?.(
      { msgId: msg.key.id, kind: info.kind, size: dl.buffer.length, source: dl.source },
      'التُقطت وسائط عرض مرة واحدة'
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

  /** يبني هدف التنزيل لرسالة مردود عليها (يستخدم الأصل إن كان الاقتباس ناقصًا) */
  buildReplyTarget(ctx = {}) {
    const original = this.getOriginal(ctx.jid, ctx.quotedId);
    const quotedMessage = chooseQuotedMediaMessage(ctx.quotedRaw || ctx.quoted, original);
    return buildQuotedMediaTarget({
      jid: ctx.jid,
      quotedMessage,
      quotedId: ctx.quotedId,
      quotedParticipant: ctx.quotedParticipant,
      fromMe: this.isQuotedFromMe(ctx)
    });
  }

  /** ينزّل وسائط الرسالة المردود عليها لأمر `.شوف`/`.احفظ` */
  async downloadForReply(ctx = {}) {
    const id = ctx.quotedId;
    if (id) {
      const captured = this.cache.get(id);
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
    const target = this.buildReplyTarget(ctx);
    if (!target) {
      this.logger?.warn?.(
        { quotedId: id, hasQuoted: Boolean(ctx.quotedRaw || ctx.quoted) },
        'تعذّر بناء هدف تنزيل الرسالة المردود عليها'
      );
      return {
        buffer: null,
        tooBig: false,
        error: 'invalid',
        reason: 'invalid_target',
        details: [],
        source: null,
        kind: mediaTypeOf(ctx.quoted) || null,
        mimetype: '',
        caption: ''
      };
    }
    const res = await this._downloadTarget(target);
    const chosen = target.inner || unwrapViewOnce(target.message);
    return {
      ...res,
      kind: target.kind || mediaTypeOf(chosen),
      mimetype: String(target.media?.mimetype || '').toLowerCase(),
      caption: mediaCaption(chosen)
    };
  }

  async _downloadTarget(target, { timeoutMs, contentTimeoutMs } = {}) {
    if (!target) {
      return { buffer: null, tooBig: false, error: 'invalid', reason: 'invalid_target', details: [], source: null };
    }
    const maxBytes = this.cfg?.limits?.maxMediaBytes ?? Infinity;
    const canUpdate = typeof this.sock?.updateMediaMessage === 'function';
    const downloadContent =
      typeof downloadContentFromMessage === 'function'
        ? async ({ media, mediaKey }) => {
            const stream = await downloadContentFromMessage(media, downloadTypeOf(mediaKey), {});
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
        downloadMediaMessage(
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
