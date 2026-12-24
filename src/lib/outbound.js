/**
 * ملف: src/lib/outbound.js
 * الوظيفة: طابور الإرسال الموحّد للبوت: يباعد الرسائل قليلًا، يعيد المحاولة،
 *         ويرسل النص/الأزرار/القوائم/الصور/الصوت/الملصقات ويحذف الرسائل.
 */
import { buildButtonsContent, buildListContent, buttonsToText, listToText } from './buttons.js';
import { sanitizeText } from './safety.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * طابور إرسال واحد: يباعد الرسائل قليلًا (مع عشوائية خفيفة) لتقليل مخاطر الحظر،
 * ويحوّل الأزرار/القوائم إلى نص تلقائيًا لو رفضتها المكتبة أو العميل.
 */
export class Outbound {
  constructor({ sock, logger, limits }) {
    this.sock = sock;
    this.logger = logger;
    this.limits = limits;
    this.chain = Promise.resolve();
    this.lastSendAt = 0;
  }

  _enqueue(task) {
    this.chain = this.chain.then(task, task);
    return this.chain;
  }

  async _pace() {
    const gap = Math.max(0, this.limits.minSendIntervalMs || 0);
    const jitter = gap > 0 ? Math.floor(Math.random() * Math.min(250, gap)) : 0;
    const wait = Math.max(0, this.lastSendAt + gap + jitter - Date.now());
    if (wait > 0) await sleep(wait);
    this.lastSendAt = Date.now();
  }

  async send(jid, content, opts = {}) {
    return this._enqueue(async () => {
      await this._pace();
      let lastErr;
      const sendOpts = {};
      if (opts.quoted) sendOpts.quoted = opts.quoted;
      if (Array.isArray(opts.mentions) && opts.mentions.length) sendOpts.mentions = opts.mentions;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          return await this.sock.sendMessage(jid, content, Object.keys(sendOpts).length ? sendOpts : undefined);
        } catch (err) {
          lastErr = err;
          if (attempt === 0) await sleep(400);
        }
      }
      throw lastErr;
    });
  }

  async sendText(jid, text, opts = {}) {
    const body = sanitizeText(text, this.limits.maxMessageLength);
    if (!body) return null;
    return this.send(jid, { text: body }, opts);
  }

  async sendButtons(jid, spec, opts = {}) {
    const content = buildButtonsContent(spec);
    try {
      return await this.send(jid, content, opts);
    } catch (err) {
      this.logger?.warn?.({ err: err?.message }, 'فشل إرسال الأزرار، نرجع للنص');
      return this.sendText(jid, buttonsToText(spec), opts);
    }
  }

  async sendList(jid, spec, opts = {}) {
    const content = buildListContent(spec);
    try {
      return await this.send(jid, content, opts);
    } catch (err) {
      this.logger?.warn?.({ err: err?.message }, 'فشل إرسال القائمة، نرجع للنص');
      return this.sendText(jid, listToText(spec), opts);
    }
  }

  async sendImage(jid, buffer, caption = '', mimetype = 'image/png', opts = {}) {
    try {
      return await this.send(jid, { image: buffer, caption: sanitizeText(caption, 1000), mimetype }, opts);
    } catch (err) {
      this.logger?.warn?.({ err: err?.message }, 'فشل إرسال الصورة');
      throw err;
    }
  }

  async sendAudio(jid, buffer, mimetype = 'audio/mpeg', opts = {}) {
    return this.send(jid, { audio: buffer, mimetype }, opts);
  }

  /** يرسل ملصقًا (webp) — يُستخدم في أوامر حفظ/إرسال الملصقات */
  async sendSticker(jid, buffer, opts = {}) {
    return this.send(jid, { sticker: buffer, mimetype: 'image/webp' }, opts);
  }

  async typing(jid) {
    try {
      await this.sock.sendPresenceUpdate('composing', jid);
    } catch {
      // غير حرج
    }
  }

  async deleteMessage(jid, key) {
    try {
      return await this.send(jid, { delete: key });
    } catch (err) {
      this.logger?.warn?.({ err: err?.message }, 'فشل حذف الرسالة');
      return null;
    }
  }
}
