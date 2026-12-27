/**
 * ملف: src/lib/outbound.js
 * الوظيفة: طابور الإرسال الموحّد للبوت: يباعد الرسائل قليلًا، يعيد المحاولة،
 *         ويرسل النص/الأزرار/القوائم/الصور/الصوت/الملصقات ويحذف الرسائل،
 *         ويحتفظ بآخر نص لكل محادثة ليستخدمه أمر «.إعادة»، ويوفر بديلًا
 *         نصيًا مزخرفًا إذا فشلت الأزرار أو القوائم التفاعلية.
 *         إضافة 1.10.3: يتذكّر معرّفات الرسائل التي أرسلها البوت (ownIds) حتى
 *         يعرف الرد على رسالة البوت نفسه يحتاج fromMe في مفتاح التنزيل.
 */
import { buildButtonsContent, buildListContent, buildInteractiveButtonsContent, buttonsToText, listToText } from './buttons.js';
import { buildContactContent } from './contact.js';
import { sanitizeText } from './safety.js';
import { attachVerifiedContext, buildVerifiedQuote, normalizeUserJid, verifiedQuoteContext } from './verified-quote.js';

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
    // آخر نص أُرسل في كل محادثة (يستخدمه أمر «.إعادة»)
    this.lastTexts = new Map();
    // معرّفات آخر الرسائل التي أرسلها البوت (لتمييز الرد على رسالة البوت نفسه)
    this.ownIds = new Map();
  }

  _rememberOwnId(id) {
    if (!id) return;
    const key = String(id);
    this.ownIds.set(key, Date.now());
    while (this.ownIds.size > 300) {
      this.ownIds.delete(this.ownIds.keys().next().value);
    }
  }

  /** هل هذه الرسالة أرسلها البوت نفسه من هذه الجلسة؟ */
  isOwnMessage(id) {
    return Boolean(id && this.ownIds.has(String(id)));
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

  /** معرّف البوت نفسه (JID) ليكون هو صاحب الاقتباس المزوّخ في كل الرسائل */
  _participantJid() {
    return normalizeUserJid(this.sock?.user?.id || this.sock?.user?.jid) || '0@s.whatsapp.net';
  }

  async send(jid, content, opts = {}) {
    return this._enqueue(async () => {
      await this._pace();
      let lastErr;
      const sendOpts = {};
      const mentioned = Array.isArray(opts.mentions) && opts.mentions.length ? [...opts.mentions] : null;
      const isUtility = Boolean(content && typeof content === 'object' && ('delete' in content || 'react' in content));
      let payload = content;
      // الاقتباس المزوّخ «DAZAI VERIFIED» يُرفق مع كل ردود البوت (إلا إن طُلب تعطيله)
      // ويكون داخل محتوى الرسالة نفسها (contextInfo) فلا يعتمد على نوع الرسالة:
      // نص، صورة، فيديو، صوت، ملصق، جهة اتصال، أزرار، قائمة، رسالة تفاعلية.
      if (opts.noVerify) {
        if (opts.quoted) sendOpts.quoted = opts.quoted;
      } else if (!isUtility) {
        const now = Date.now();
        const contextInfo = verifiedQuoteContext(now, this._participantJid());
        if (mentioned) contextInfo.mentionedJid = mentioned;
        payload = attachVerifiedContext(content, contextInfo);
        sendOpts.quoted = buildVerifiedQuote(now);
      }
      if (mentioned) sendOpts.mentions = mentioned;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const res = await this.sock.sendMessage(jid, payload, Object.keys(sendOpts).length ? sendOpts : undefined);
          if (res?.key?.id) this._rememberOwnId(res.key.id);
          return res;
        } catch (err) {
          lastErr = err;
          if (attempt === 0) await sleep(400);
        }
      }
      throw lastErr;
    });
  }

  /** آخر نص أرسله البوت في هذه المحادثة (لأمر «.إعادة») */
  getLastText(jid) {
    return this.lastTexts.get(jid) || '';
  }

  _remember(jid, text) {
    const body = String(text ?? '').trim();
    if (body) this.lastTexts.set(jid, body);
  }

  async sendText(jid, text, opts = {}) {
    const body = sanitizeText(text, this.limits.maxMessageLength);
    if (!body) return null;
    this._remember(jid, body);
    return this.send(jid, { text: body }, opts);
  }

  async sendButtons(jid, spec, opts = {}) {
    const content = buildButtonsContent(spec);
    try {
      const res = await this.send(jid, content, opts);
      this._remember(jid, spec.body);
      return res;
    } catch (err) {
      this.logger?.warn?.({ err: err?.message }, 'فشل إرسال الأزرار، نرجع للنص');
      return this.sendText(jid, buttonsToText(spec), opts);
    }
  }

  async sendList(jid, spec, opts = {}) {
    const content = buildListContent(spec);
    try {
      const res = await this.send(jid, content, opts);
      this._remember(jid, spec.body);
      return res;
    } catch (err) {
      this.logger?.warn?.({ err: err?.message }, 'فشل إرسال القائمة، نرجع للنص');
      return this.sendText(jid, listToText(spec), opts);
    }
  }

  /**
   * قائمة تفاعلية ببديل نصي مخصص (قائمة الأوامر الكاملة مثلًا).
   * لو فشل الإرسال التفاعلي نرسل النص المخصص بدلًا من نص القائمة المختصر.
   */
  async sendListSafe(jid, spec, fallbackText, opts = {}) {
    const content = buildListContent(spec);
    try {
      const res = await this.send(jid, content, opts);
      this._remember(jid, spec.body);
      return res;
    } catch (err) {
      this.logger?.warn?.({ err: err?.message }, 'فشل إرسال القائمة، نرجع للنص الكامل');
      // البديل قد يكون عدة رسائل (قائمة الأوامر الكاملة) أو نصًا واحدًا
      const parts = Array.isArray(fallbackText) ? fallbackText : [fallbackText || listToText(spec)];
      let last = null;
      for (const part of parts) {
        if (!String(part ?? '').trim()) continue;
        last = await this.sendText(jid, part, opts);
      }
      return last;
    }
  }

  /**
   * قائمة رئيسية برسالة واحدة: صورة + نص + أزرار تفاعلية.
   * لو فشل الإرسال التفاعلي نرسل صورة واحدة بكابشن مختصر (بلا رسالة ثانية).
   */
  async sendMenuInteractive(jid, spec, opts = {}) {
    const fallbackCaption = String(spec.fallbackCaption || spec.body || '').trim();
    let content = null;
    try {
      content = buildInteractiveButtonsContent({
        image: spec.imageBuffer || null,
        imageUrl: spec.imageUrl || null,
        body: spec.body,
        footer: spec.footer,
        buttons: spec.buttons
      });
    } catch (err) {
      this.logger?.warn?.({ err: err?.message }, 'فشل بناء القائمة التفاعلية');
    }
    if (content) {
      try {
        const res = await this.send(jid, content, opts);
        this._remember(jid, spec.body);
        return res;
      } catch (err) {
        this.logger?.warn?.({ err: err?.message }, 'فشل إرسال القائمة التفاعلية، نرسل صورة واحدة');
      }
    }
    if (spec.imageBuffer) {
      try {
        return await this.sendImage(jid, spec.imageBuffer, fallbackCaption, spec.imageMimetype || 'image/jpeg', opts);
      } catch {
        // نجرب النص
      }
    }
    return this.sendText(jid, fallbackCaption || spec.body || 'القائمة', opts);
  }

  async sendImage(jid, buffer, caption = '', mimetype = 'image/png', opts = {}) {
    try {
      return await this.send(jid, { image: buffer, caption: sanitizeText(caption, 1000), mimetype }, opts);
    } catch (err) {
      this.logger?.warn?.({ err: err?.message }, 'فشل إرسال الصورة');
      throw err;
    }
  }

  async sendVideo(jid, buffer, caption = '', mimetype = 'video/mp4', opts = {}) {
    try {
      return await this.send(jid, { video: buffer, caption: sanitizeText(caption, 1000), mimetype }, opts);
    } catch (err) {
      this.logger?.warn?.({ err: err?.message }, 'فشل إرسال الفيديو');
      throw err;
    }
  }

  async sendAudio(jid, buffer, mimetype = 'audio/mpeg', opts = {}) {
    // 1.10.14: ptt اختياري (رسالة صوتية بدل ملف صوت) — يُستخدم عند فتح «عرض مرة واحدة» الصوتي
    const content = { audio: buffer, mimetype, ...(opts.ptt ? { ptt: true } : {}) };
    return this.send(jid, content, opts);
  }

  /** يرسل ملصقًا (webp) — يُستخدم في أوامر حفظ/إرسال الملصقات */
  async sendSticker(jid, buffer, opts = {}) {
    return this.send(jid, { sticker: buffer, mimetype: 'image/webp' }, opts);
  }

  /** يرسل بطاقة جهة اتصال (vCard) بصيغة رسالة contacts */
  async sendContact(jid, contact = {}, opts = {}) {
    const content = buildContactContent(contact);
    try {
      this._remember(jid, `👤 جهة اتصال: ${content.contacts.displayName}`);
      return await this.send(jid, content, opts);
    } catch (err) {
      this.logger?.warn?.({ err: err?.message }, 'فشل إرسال جهة الاتصال، نرجع للنص');
      return this.sendText(jid, `👤 ${content.contacts.displayName}\n${contact.phone || ''}`.trim(), opts);
    }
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
      return this.send(jid, { delete: key });
    } catch (err) {
      this.logger?.warn?.({ err: err?.message }, 'فشل حذف الرسالة');
      return null;
    }
  }
}
