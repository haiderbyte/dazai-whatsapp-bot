/**
 * ملف: src/handler.js
 * الوظيفة: خط معالجة رسائل واتساب: كشف الرسائل المحذوفة، مكافحة الروابط،
 *         فحص قوائم الوصول (سماح/حظر)، فهم الأزرار والقوائم التفاعلية،
 *         فحص الصلاحيات (مالك/مشرف)، ثم تشغيل الأمر المناسب وبناء سياقه.
 */
import * as baileys from './lib/baileys.js';
import { parseCommand, normalizeArabic, extractTargetJid, jidUser } from './lib/text.js';
import { matchPlainIntent } from './lib/plain-intents.js';
import { extractMessageText, containsLink, sanitizeText, LruCache } from './lib/safety.js';
import { matchOwner, senderIdentifiers, isGroupAdmin, isBotAdmin, sameUser, botIdentifiers, getBotIdentity } from './lib/permissions.js';
import { createMemberDirectory } from './lib/members.js';
import { frame, errFrame } from './lib/frames.js';
import { extractViewOnceMedia, unwrapViewOnce, buildQuotedMediaTarget, buildOwnMediaTarget } from './lib/viewonce.js';
import { downloadTargetMedia } from './lib/media-download.js';
import { buildWelcomeImage } from './lib/stellar-media.js';
// 1.11.0: معرّفات أوامر الألعاب التي تُحتسب في مهام «العب ألعابًا»
import { GAME_COMMAND_IDS } from './data/missions.js';

// 1.12.0: مساعدات كابتشا والملخص اليومي والتحقق من إجابة الكابتشا
import { buildCaptchaQuestion, isCaptchaAnswer, formatDailyDigest } from './plugins/extra-admin.js';

const { getContentType, downloadMediaMessage } = baileys;

/** 1.12.0: هل النص حروف إنجليزية كبيرة في معظمه؟ (لمنع الكابس) */
export function isMostlyCaps(text) {
  const s = String(text || '').trim();
  if (s.length < 12) return false;
  const letters = s.match(/[A-Za-z]/g) || [];
  if (letters.length < 8) return false;
  const upper = letters.filter((ch) => ch === ch.toUpperCase()).length;
  return upper / letters.length >= 0.7;
}

/** 1.12.0: هل الرسالة معاد توجيهها (forward)؟ */
export function isForwardedMessage(message, contentInfo = null) {
  if (contentInfo?.isForwarded || Number(contentInfo?.forwardingScore || 0) > 0) return true;
  const m = message || {};
  if (m.forwardedNewsletterMessageInfo) return true;
  if (Number(m.messageContextInfo?.forwardingScore || 0) > 0) return true;
  for (const val of Object.values(m)) {
    if (!val || typeof val !== 'object') continue;
    const ci = val.contextInfo;
    if (ci?.isForwarded || Number(ci?.forwardingScore || 0) > 0 || ci?.forwardedNewsletterMessageInfo) return true;
  }
  return false;
}

/** 1.12.0: تاريخ وساعة المنطقة الزمنية (لملخص المجموعة اليومي) */
export function adenDateTimeParts(ms = Date.now(), tz = 'Asia/Aden') {
  const d = new Date(ms);
  try {
    const dateKey = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
    const hour = Number(
      new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).format(d)
    );
    return { dateKey, hour };
  } catch {
    return { dateKey: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
  }
}

export function readInteractiveResponse(msg) {
  if (typeof baileys.getInteractiveResponse === 'function') {
    try {
      const res = baileys.getInteractiveResponse(msg);
      if (res && typeof res === 'object') return res;
    } catch {
      // نكمل بالقراءة اليدوية
    }
  }
  const m = msg?.message;
  if (!m) return null;
  if (m.templateButtonReplyMessage) {
    return {
      type: 'template',
      id: m.templateButtonReplyMessage.selectedId || '',
      text: m.templateButtonReplyMessage.selectedDisplayText || ''
    };
  }
  if (m.listResponseMessage) {
    return {
      type: 'list',
      id: m.listResponseMessage.singleSelectReply?.selectedRowId || '',
      title: m.listResponseMessage.title || ''
    };
  }
  if (m.buttonsResponseMessage) {
    return { type: 'buttons', id: m.buttonsResponseMessage.selectedButtonId || '', text: '' };
  }
  if (m.interactiveResponseMessage) {
    try {
      const p = JSON.parse(m.interactiveResponseMessage.nativeFlowResponseMessage?.paramsJson || '{}');
      return { type: 'native_flow', id: typeof p.id === 'string' ? p.id : '', text: '' };
    } catch {
      return null;
    }
  }
  return null;
}

function localContentType(message) {
  if (!message || typeof message !== 'object') return null;
  for (const k of Object.keys(message)) {
    if (k === 'messageContextInfo' || k === 'senderKeyDistributionMessage') continue;
    if (message[k] && typeof message[k] === 'object') return k;
  }
  return null;
}

function getContextInfo(message) {
  try {
    const type = (typeof getContentType === 'function' ? getContentType(message) : null) || localContentType(message);
    if (!type) return null;
    const content = message[type];
    return content?.contextInfo || null;
  } catch {
    return null;
  }
}


export class MessageHandler {
  constructor({ sock, cfg, logger, services }) {
    this.sock = sock;
    this.cfg = cfg;
    this.logger = logger;
    this.services = services;
    this.active = 0;
    this.replyCache = new LruCache(600);
    this.rawCache = new LruCache(400);
    // آخر أسماء عرض معروفة لكل مرسل (لصورة الترحيب ومنشن العضو الجديد)
    this.pushNames = new LruCache(400);
    // 1.12.0: حالات المزايا الجديدة في الذاكرة (كابتشا، بطيء، ملخص يومي)
    this.captcha = new Map();
    this.slowTimes = new Map();
    this.absenceNotified = new Map();
    this.digest = new Map();
    this.digestTimer = null;
  }

  /** يُستخدم من Baileys لإعادة إرسال الرسائل وفك تشفير الردود */
  getMessage(key) {
    if (!key?.id) return undefined;
    return this.rawCache.get(key.id);
  }

  async _groupMetadata(jid, { fresh = false } = {}) {
    try {
      const cache = this.services.runtime.groupCache;
      if (!fresh && cache) {
        const hit = await cache.get(jid);
        if (hit) return hit;
      }
      const meta = await this.sock.groupMetadata(jid);
      if (cache) await cache.set(jid, meta);
      return meta;
    } catch (err) {
      this.logger?.debug?.({ err: err?.message }, 'تعذّر جلب بيانات المجموعة');
      return null;
    }
  }

  onUpsert({ messages = [], type } = {}) {
    if (type && type !== 'notify' && type !== 'append') return;
    for (const msg of messages) {
      if (!msg?.message || !msg.key) continue;
      if (this.active >= this.cfg.limits.maxConcurrentTasks) {
        this.logger?.warn?.('تم تجاوز الحد الأقصى للمهام المتزامنة، تجاهل رسالة');
        continue;
      }
      this.active += 1;
      this.handleMessage(msg)
        .catch((err) => this.logger?.error?.({ err: err?.message }, 'خطأ في معالجة رسالة'))
        .finally(() => {
          this.active -= 1;
        });
    }
  }

  async handleMessage(msg) {
    const key = msg.key;
    if (key.fromMe) return;
    const jid = key.remoteJid;
    if (jid === 'status@broadcast') {
      await this._handleStatus(msg);
      return;
    }
    if (!jid || jid.endsWith('@broadcast')) return;
    if (!msg.message) return;
    // 1.10.15: عدّ المحادثات التي شاهدها البوت (لأمر .معلومات)
    if (this.services.runtime) {
      if (!this.services.runtime.chats) this.services.runtime.chats = new Set();
      this.services.runtime.chats.add(jid);
    }

    // حذف الرسائل (revoke) يصل كـ protocolMessage
    const protocol = msg.message.protocolMessage;
    if (protocol) {
      if (protocol.key) await this.onRevoke(protocol.key);
      return;
    }

    this.services.runtime.stats.messagesHandled += 1;

    const isGroup = jid.endsWith('@g.us');
    const sender = isGroup ? key.participant || msg.participant : jid;
    if (!sender) return;
    // 1.12.0: تسجيل آخر رسائل المجموعة في الذاكرة (لأمر .امسح)
    if (isGroup && key.id) {
      const rt = this.services.runtime;
      if (rt) {
        if (!(rt.recentMessages instanceof Map)) rt.recentMessages = new Map();
        const arr = rt.recentMessages.get(jid) || [];
        arr.push({ remoteJid: jid, id: key.id, fromMe: false, participant: sender });
        while (arr.length > 60) arr.shift();
        rt.recentMessages.set(jid, arr);
      }
    }
    if (msg.pushName) this.pushNames.set(sender, String(msg.pushName).slice(0, 60));
    const contentInfo = getContextInfo(msg.message);
    // الرسالة المردود عليها: نفكّ غلاف «العرض مرة واحدة» إن كانت مغلّفة
    const quotedRaw = contentInfo?.quotedMessage || null;
    const quoted = quotedRaw ? unwrapViewOnce(quotedRaw) : null;
    const viewOnceMedia = extractViewOnceMedia(msg.message);
    const quotedParticipant = contentInfo?.participant || null;
    const quotedId = contentInfo?.stanzaId || null;
    // هل الرسالة المردود عليها من البوت نفسه؟ (لاختيار fromMe الصحيح في مفتاح التنزيل)
    const quotedFromMe = quotedParticipant ? sameUser(quotedParticipant, this.sock?.user?.id || '') : false;
    const rawMentions = Array.isArray(contentInfo?.mentionedJid) ? contentInfo.mentionedJid : [];
    let mentions = rawMentions;

    const text = extractMessageText(msg.message) || '';
    if (!text && !viewOnceMedia && !msg.message.protocolMessage) {
      // نُخزن الوسائط الخام فقط لإمكانية التحميل كرد
      this.rawCache.set(key.id, msg.message);
      return;
    }

    // تخزين مؤقت للرسائل (لكشف المحذوف/إعادة الإرسال) في الذاكرة فقط
    this.rawCache.set(key.id, msg.message);
    this.replyCache.set(key.id, {
      text: sanitizeText(text, 800),
      sender,
      jid,
      isGroup,
      at: Date.now()
    });

    const metadata = isGroup ? await this._groupMetadata(jid) : null;
    // Resolver موحّد: يحوّل @lid إلى رقم الهاتف إن عرفه participant ويعطي مفتاحًا ثابتًا للعضو
    const members = createMemberDirectory({ metadata, pushNames: this.pushNames });
    const senderRecord = members.resolve(sender);
    const senderKey = senderRecord.key || sender;
    const senderName = members.nameOf(senderKey);
    if (msg.pushName) {
      const push = String(msg.pushName).slice(0, 60);
      for (const id of [sender, senderKey, ...(senderRecord.ids || [])]) if (id) this.pushNames.set(id, push);
    }
    // وحّد الإشارات إلى المفتاح المعروف للعضو (phoneNumber إن وُجد) حتى لا يفشل التخزين/المقارنة
    mentions = [];
    for (const j of rawMentions) {
      const cj = members.keyOf(j) || j;
      if (cj && !mentions.some((x) => sameUser(x, cj))) mentions.push(cj);
    }
    this.replyCache.set(key.id, {
      text: sanitizeText(text, 800),
      sender: senderKey,
      senderName,
      jid,
      isGroup,
      at: Date.now()
    });
    const senderAdmin = isGroup ? isGroupAdmin(metadata, sender) : false;
    const botJid = this.sock?.user?.id || '';
    const botAdmin = isGroup ? isBotAdmin(metadata, botJid) : false;
    // كشف المالك: نجمع كل معرّفات المرسل (JID، senderPn، participantAlt، LID…) + المفتاح الموحّد
    const senderIds = [...new Set([
      ...senderIdentifiers({ jid, participant: sender, message: msg, contentInfo }),
      ...(senderRecord.ids || []),
      senderKey
    ].filter(Boolean))];
    const ownerCheck = matchOwner(this.cfg.owners, senderIds);
    const owner = ownerCheck.isOwner;
    if (owner) {
      this.logger?.debug?.({ sender, matched: ownerCheck.matched }, 'المرسل مالك البوت ✅');
    } else if (this.cfg.owners?.length) {
      this.logger?.debug?.({ sender, senderIds }, 'المرسل ليس في قائمة المالكين');
    } else {
      this.logger?.warn('قائمة المالكين فارغة — اضبط BOT_OWNERS في .env أو owners في config.json');
    }

    // فحص قوائم التحكم بالوصول (المحظورون/قائمة السماح) — يتحكم بها المالك فقط
    if (this.services.access) {
      const allowed = this.services.access.isAllowed({ jid, sender: senderKey, isOwner: owner });
      if (!allowed) return; // صامت: لا نرد على المحظورين
      if (!owner) {
        if (this.services.access.isMuted?.({ jid, sender: senderKey })) return;
        if (isGroup && this.services.access.get().muteGroups) return;
      }
    }

    const groupSettings = isGroup ? this.services.groups?.get?.(jid) : null;

    // 1.12.0: كابتشا العضو الجديد — أول رسالة منه بعد الدخول لازم تكون إجابة صحيحة
    if (isGroup && text) {
      const ckey = jid + ':' + senderKey;
      const pending = this.captcha.get(ckey);
      if (pending) {
        if (isCaptchaAnswer(text, pending.answer)) {
          if (pending.timer) clearTimeout(pending.timer);
          this.captcha.delete(ckey);
          await this.services.outbound
            .sendText(jid, '✅ تم التحقق من ' + pending.mention + '، أهلاً بك.', { mentions: [pending.jid] })
            .catch(() => {});
          return;
        }
        pending.tries -= 1;
        if (pending.tries <= 0) {
          if (pending.timer) clearTimeout(pending.timer);
          this.captcha.delete(ckey);
          await this._kickForCaptcha(jid, pending);
          return;
        }
        await this._safeSend(
          jid,
          '❌ إجابة غلط. باقي عندك ' + pending.tries + ' محاولة — الجواب على: ' + pending.q + ' = ؟',
          msg
        );
        return;
      }
    }

    // 1.12.0: الوضع البطيء + منع الكابس + منع التوجيه (لغير المشرفين)
    if (isGroup && !senderAdmin && !owner && groupSettings) {
      if (Number(groupSettings.slowmode) > 0) {
        const skey = jid + ':' + senderKey;
        const last = this.slowTimes.get(skey) || 0;
        const now = Date.now();
        const gap = Number(groupSettings.slowmode) * 1000;
        if (last && now - last < gap) {
          if (botAdmin) await this._deleteMessageSafe(jid, msg.key);
          return;
        }
        this.slowTimes.set(skey, now);
        if (this.slowTimes.size > 2000) {
          const old = this.slowTimes.keys().next().value;
          this.slowTimes.delete(old);
        }
      }
      if (groupSettings.antiCaps && isMostlyCaps(text)) {
        if (botAdmin) await this._deleteMessageSafe(jid, msg.key);
        await this._safeSend(jid, '🔠 يبدو أنك كتبت بحروف كبيرة (كابس) — حاول تكتب بحروف عادية.', msg);
        return;
      }
      if (groupSettings.antiForward && isForwardedMessage(msg.message, contentInfo)) {
        if (botAdmin) await this._deleteMessageSafe(jid, msg.key);
        await this._safeSend(jid, '↪️ الرسائل المعاد توجيهها ممنوعة في هذه المجموعة.', msg);
        return;
      }
    }

    // 1.12.0: رد تلقائي على من يذكر عضوًا غائبًا (.غائب)
    if (isGroup && this.services.extra?.findAbsent) {
      const targets = [...new Set([...(mentions || []), ...(quotedParticipant ? [quotedParticipant] : [])])];
      const absent = this.services.extra.findAbsent(targets);
      if (absent) {
        const ids = [sender, senderKey, ...(senderRecord.ids || [])].map(jidUser).filter(Boolean);
        if (!ids.includes(absent.key)) {
          const nkey = jid + ':' + senderKey + ':' + absent.key;
          const last = this.absenceNotified.get(nkey) || 0;
          if (!last || Date.now() - last > 10 * 60 * 1000) {
            this.absenceNotified.set(nkey, Date.now());
            const mm = members.mentionOf
              ? members.mentionOf(absent.key)
              : { text: '@' + absent.key, jids: [absent.key] };
            await this.services.outbound
              .sendText(jid, '🌙 ' + mm.text + ' غائب حاليًا: ' + (absent.reason || 'مشغول'), {
                quoted: msg,
                mentions: mm.jids
              })
              .catch(() => {});
          }
        }
      }
    }

    // 1.12.0: عدّ رسائل المجموعة للملخص اليومي
    if (isGroup && groupSettings?.dailyDigest) this._recordDigest(jid, senderKey);

    // 1.11.0: تقدّم مهمة «أرسل رسائل» — كل رسالة من عضو مسموح له تُحسب في مجموعته
    try {
      const missionGroupId = isGroup ? jid : 'private';
      this.services.economy?.addMissionProgress?.(missionGroupId, senderKey, 'messages', 1);
    } catch {
      // تقدّم المهام تحسيني ولا يوقف المعالجة
    }

    // حفظ تلقائي لوسائط «العرض مرة واحدة» لو المالك فعّل الإعداد
    if (viewOnceMedia) {
      if (this.cfg.viewOnceAutoSave) {
        await this._autoSaveViewOnce({ msg, jid, sender });
      }
      if (!text) return; // رسالة عرض مرة واحدة بلا أمر — انتهى دورها
    }

    // تعليم الرسائل كمقروءة تلقائيًا إن فعّل المالك وضع القراءة
    if (this.cfg.readReceipts && typeof this.sock?.readMessages === 'function') {
      try {
        await this.sock.readMessages([key]);
      } catch {
        // القراءة اختيارية ولا تعطل المعالجة
      }
    }

    // فحص مكافحة الروابط والكتم (لغير المشرفين في المجموعات)
    if (isGroup && !senderAdmin && !owner) {
      const settings = this.services.groups.get(jid);
      // 1.10.15: عضو مكتوم (.كتم) — البوت يحذف رسالته بصمت إن كان مشرفًا وإلا يتجاهلها
      if (Array.isArray(settings.muted) && settings.muted.length) {
        const ids = [sender, senderKey, ...(senderRecord.ids || [])].filter(Boolean);
        const isMuted = settings.muted.some((m) =>
          ids.some((id) => sameUser(m, id) || (jidUser(m) && jidUser(m) === jidUser(id)))
        );
        if (isMuted) {
          if (botAdmin && typeof this.sock?.sendMessage === 'function') {
            try {
              await this.sock.sendMessage(jid, { delete: msg.key });
            } catch {
              // تجاهل فشل الحذف
            }
          }
          return;
        }
      }
      if (settings.antilink && containsLink(text)) {
        await this._enforceAntilink({ msg, jid, sender: senderKey, settings, botAdmin, members });
        return;
      }
    }

    // الردود التفاعلية (أزرار/قوائم)
    const interactive = readInteractiveResponse(msg);
    let parsed = { isCommand: false };
    let interactionId = null;
    if (interactive?.id) {
      interactionId = String(interactive.id);
      if (interactionId.startsWith('menu:')) {
        parsed = {
          isCommand: true,
          rawName: 'قائمة',
          name: normalizeArabic('قائمة'),
          rest: interactionId.slice(5),
          args: [interactionId.slice(5)]
        };
      } else if (interactionId.startsWith('cmd:')) {
        const cmd = this.services.registry.findById(interactionId.slice(4));
        if (!cmd) return;
        parsed = {
          isCommand: true,
          rawName: cmd.name,
          name: normalizeArabic(cmd.name),
          rest: '',
          args: []
        };
      } else if (interactionId.startsWith('shop:')) {
        // زر شراء من قائمة المتجر: نحوّله لأمر «شراء» مع اسم الصنف
        const item = interactionId.slice(5);
        parsed = {
          isCommand: true,
          rawName: 'شراء',
          name: normalizeArabic('شراء'),
          rest: item,
          args: item ? [item] : []
        };
      } else if (interactionId.startsWith('mission:')) {
        // 1.11.0: أزرار المهام (استلام مهمة / استلام الكل / التبديل بين اليومي والأسبوعي)
        const value = interactionId.slice(8).replace(/:/g, ' ');
        parsed = {
          isCommand: true,
          rawName: 'مهام',
          name: normalizeArabic('مهام'),
          rest: value,
          args: value ? value.split(/\s+/).filter(Boolean) : []
        };
      } else if (interactionId.startsWith('pshop:')) {
        // 1.11.0: أزرار أقسام متجر النقاط (ألقاب/أدوات/مزايا)
        const value = interactionId.slice(6).replace(/:/g, ' ');
        parsed = {
          isCommand: true,
          rawName: 'متجر',
          name: normalizeArabic('متجر'),
          rest: value,
          args: value ? value.split(/\s+/).filter(Boolean) : []
        };
      } else if (interactionId.startsWith('rps:')) {
        // زر اختيار في لعبة حجر/ورقة/مقص
        const choice = interactionId.slice(4);
        parsed = {
          isCommand: true,
          rawName: 'حجره',
          name: normalizeArabic('حجره'),
          rest: choice,
          args: choice ? [choice] : []
        };
      } else if (interactionId.startsWith('stick:')) {
        // زر اختيار ملصق من القائمة → أمر «ملصق» باسم الملصق
        const value = interactionId.slice(6);
        parsed = {
          isCommand: true,
          rawName: 'ملصق',
          name: normalizeArabic('ملصق'),
          rest: value,
          args: value ? [value] : []
        };
      } else if (interactionId.startsWith('set:')) {
        // زر تبديل في لوحة الإعدادات → أمر «اعدادات» مع الخيار والقيمة
        const value = interactionId.slice(4);
        parsed = {
          isCommand: true,
          rawName: 'اعدادات',
          name: normalizeArabic('اعدادات'),
          rest: value,
          args: value.split(/\s+/).filter(Boolean)
        };
      } else if (interactionId.startsWith('ai:')) {
        // أزرار متابعة رد الذكاء: تلخيص/ترجمة/صوت لآخر جواب
        const action = interactionId.slice(3);
        const lastAnswer = this._lastAiAnswer(`${jid}:${sender}`);
        const followUps = {
          summarize: 'تلخيص',
          translate: 'ترجمه',
          voice: 'صوت',
          again: 'ذكاء'
        };
        const target = followUps[action];
        if (target) {
          parsed = {
            isCommand: true,
            rawName: target,
            name: normalizeArabic(target),
            rest: action === 'again' ? '' : lastAnswer,
            args: action === 'again' || !lastAnswer ? [] : [lastAnswer]
          };
        }
      } else if (interactionId.startsWith('ans:')) {
        // زر إجابة في الألعاب (كويز/لغز/تحدي/تخمين) → أمر «جواب»
        const value = interactionId.slice(4);
        parsed = {
          isCommand: true,
          rawName: 'جواب',
          name: normalizeArabic('جواب'),
          rest: value,
          args: value ? [value] : []
        };
      }else if (interactionId.startsWith('film:')) {
        // 1.12.1: أزرار الفيلم — اختيار نتيجة بحث (film:s:<id>) أو جودة للتحميل (film:q:<id>:<quality>) → أمر «فيلم»
        const value = interactionId.slice(5).replace(/:/g, ' ').trim();
        parsed = {
          isCommand: true,
          rawName: 'فيلم',
          name: normalizeArabic('فيلم'),
          rest: value,
          args: value ? value.split(/\s+/).filter(Boolean) : []
        };
      } else if (interactionId.startsWith('pin:')) {
        // 1.12.1: قائمة اختيار وسائط بينترست (pin:pick:<index>) → أمر «بين»
        const value = interactionId.slice(4).replace(/:/g, ' ').trim();
        parsed = {
          isCommand: true,
          rawName: 'بين',
          name: normalizeArabic('بين'),
          rest: value,
          args: value ? value.split(/\s+/).filter(Boolean) : []
        };
      } else if (interactionId.startsWith('app:')) {
        // 1.12.1: زر اختيار تطبيق من نتائج البحث (app:pick:<package>) → أمر «تطبيق»
        const value = interactionId.slice(4).replace(/:/g, ' ').trim();
        parsed = {
          isCommand: true,
          rawName: 'تطبيق',
          name: normalizeArabic('تطبيق'),
          rest: value,
          args: value ? value.split(/\s+/).filter(Boolean) : []
        };
      } else if (interactionId.startsWith('music:')) {
        // 1.12.1: زر جودة أغنية يوتيوب ميوزك (music:q:<videoId>:<index>) → أمر «اغنيه»
        const value = interactionId.slice(6).replace(/:/g, ' ').trim();
        parsed = {
          isCommand: true,
          rawName: 'اغنيه',
          name: normalizeArabic('اغنيه'),
          rest: value,
          args: value ? value.split(/\s+/).filter(Boolean) : []
        };
      } else if (interactionId.startsWith('book:')) {
        // 1.12.1: أزرار الكتب (book:pick:<id> أو book:<id>:<format>) → أمر «كتاب»
        const value = interactionId.slice(5).replace(/:/g, ' ').trim();
        parsed = {
          isCommand: true,
          rawName: 'كتاب',
          name: normalizeArabic('كتاب'),
          rest: value,
          args: value ? value.split(/\s+/).filter(Boolean) : []
        };
      } else if (interactionId.startsWith('ytfmt:')) {
        // 1.13.4: أزرار جودات yt-dlp (ytfmt:<token>:<index>) → أمر «تحميل» (أزيل أمر جودات في 1.13.2)
        const value = interactionId.slice(6).replace(/:/g, ' ').trim();
        parsed = {
          isCommand: true,
          rawName: 'تحميل',
          name: normalizeArabic('تحميل'),
          rest: value,
          args: value ? value.split(/\s+/).filter(Boolean) : []
        };
      }
    }
    if (!parsed.isCommand) {
      parsed = parseCommand(text, this.cfg.prefixes);
    }

    let command = null;
    if (parsed.isCommand) {
      if (interactionId?.startsWith('cmd:')) {
        command = this.services.registry.findById(interactionId.slice(4));
      } else if (parsed.prefix) {
        const afterPrefix = text.trim().slice(parsed.prefix.length).trim();
        const resolved = this.services.registry.resolveCommandText?.(afterPrefix);
        if (resolved) {
          command = resolved.command;
          parsed = {
            ...parsed,
            rawName: command.name,
            name: normalizeArabic(command.name),
            rest: resolved.rest,
            args: resolved.args
          };
        } else {
          command = this.services.registry.findByName(parsed.name);
        }
      } else {
        command = this.services.registry.findByName(parsed.name);
      }
    }

    // 1.12.0: الردود التلقائية بكلمات مفتاحية (قبل فهم الجمل العادية)
    if (!command && isGroup && text && groupSettings?.autoReplies) {
      const incoming = normalizeArabic(text);
      for (const [trigger, reply] of Object.entries(groupSettings.autoReplies)) {
        const t = normalizeArabic(trigger);
        if (t && t.length >= 2 && incoming.includes(t)) {
          try {
            await this.services.outbound.sendText(jid, String(reply), { quoted: msg });
          } catch {
            // الرد التلقائي تحسيني
          }
          return;
        }
      }
    }

    // فهم جملة عربية عادية بدون بادئة أمر (مطابقة محلية بلا ذكاء اصطناعي)
    if (!command) {
      const intent = matchPlainIntent(text, this.services.registry, { metadata });
      if (!intent) return;
      command = intent.command;
      if (intent.targetJid) {
        const tj = members.keyOf(intent.targetJid) || intent.targetJid;
        if (!mentions.some((x) => sameUser(x, tj))) mentions.push(tj);
      }
      parsed = {
        isCommand: true,
        plain: true,
        rawName: command.name,
        name: normalizeArabic(command.name),
        rest: intent.rest || '',
        args: intent.args || []
      };
    }
    if (!command) return;

    // حد معدل الأوامر
    if (!owner) {
      const rl = this.services.limiters.commands.check(sender);
      if (!rl.allowed) {
        const secs = Math.max(1, Math.ceil(rl.retryAfterMs / 1000));
        if (secs > 0) {
          // رد خفيف دون إغراق
          const rlKey = `rl:${sender}`;
          if (!this.services.cooldowns.remaining(rlKey)) {
            this.services.cooldowns.set(rlKey, 10000);
            await this._safeSend(jid, errFrame(`تمهّل شوي، جرب بعد ${secs} ثانية.`, 'حد الطلبات'), msg);
          }
        }
        return;
      }
    }

    const quotedSender = quotedParticipant ? (members.keyOf(quotedParticipant) || quotedParticipant) : null;
    const ctx = this._buildContext({
      msg,
      key,
      jid,
      sender: senderKey,
      senderRaw: sender,
      members,
      quotedSender,
      isGroup,
      metadata,
      senderAdmin,
      botAdmin,
      owner,
      parsed,
      text,
      quoted,
      quotedRaw,
      quotedParticipant,
      quotedId,
      quotedFromMe,
      mentions,
      senderIds,
      ownerCheck
    });

    // فحوص الصلاحيات
    if (command.groupOnly && !isGroup) {
      await ctx.reply(errFrame('هذا الأمر يشتغل في المجموعات فقط.', 'المجموعات'));
      return;
    }
    if (command.ownerOnly && !owner) {
      // تسجيل واضح للتشخيص: مَن حاول، وبأي معرّفات، وما المالكون المضبوطون
      this.logger?.warn?.(
        {
          cmd: command.id,
          sender,
          senderIds,
          owners: ownerCheck.owners,
          reason: ownerCheck.reason
        },
        'رفض أمر مالك: المرسل غير مطابق لقائمة المالكين'
      );
      await ctx.reply(errFrame('هذا الأمر لمالك البوت فقط.', 'صلاحيات'));
      return;
    }
    if (command.adminOnly) {
      // أوامر إدارة المجموعة للمالك فقط افتراضيًا (يمكن فتحها للمشرفين من «.اعدادات»)
      const ownerOnlyMode = this.services.access ? this.services.access.get().ownerOnlyGroupAdmin : true;
      const allowedAdmin = owner || (!ownerOnlyMode && senderAdmin);
      if (!allowedAdmin) {
        await ctx.reply(
          errFrame(ownerOnlyMode ? 'هذا الأمر لمالك البوت فقط.' : 'هذا الأمر للمشرفين فقط.', 'صلاحيات')
        );
        return;
      }
    }

    // 1.11.0: تقدّم مهمتي «استخدم أوامر» و«العب ألعابًا»
    try {
      this.services.economy?.addMissionProgress?.(ctx.groupId, ctx.sender, 'commands', 1);
      if (GAME_COMMAND_IDS.includes(command.id)) {
        this.services.economy?.addMissionProgress?.(ctx.groupId, ctx.sender, 'games', 1);
      }
    } catch {
      // تقدّم المهام تحسيني
    }

    try {
      await command.run(ctx);
    } catch (err) {
      this.logger?.error?.({ err: err?.message, cmd: command.id }, 'فشل تنفيذ أمر');
      await ctx.reply(errFrame('صار خطأ غير متوقع، جرب مرة ثانية.', 'خطأ'));
    }
  }

  _buildContext({
    msg,
    key,
    jid,
    sender,
    senderRaw = null,
    members = null,
    quotedSender = null,
    isGroup,
    metadata,
    senderAdmin,
    botAdmin,
    owner,
    parsed,
    text,
    quoted,
    quotedRaw = null,
    quotedParticipant,
    quotedId,
    quotedFromMe = false,
    mentions,
    senderIds = [],
    ownerCheck = null
  }) {
    const cfg = this.cfg;
    const self = this;
    const others = (mentions || []).filter((j) => !sameUser(j, sender));
    // أزرار سريعة افتراضية تُرفق مع أغلب الردود التفاعلية
    const defaultButtons = [
      { id: 'cmd:menu', text: '📋 الأوامر' },
      { id: 'cmd:help', text: '📋 المساعدة' }
    ];
    const groupId = isGroup ? jid : 'private';
    const senderUser = jidUser(sender);
    const memberMention = (j) => {
      if (members?.mentionOf) return members.mentionOf(j);
      return { text: `@${jidUser(j)}`, jids: j ? [j] : [] };
    };

    return {
      cfg,
      sock: this.sock,
      msg,
      key,
      jid,
      sender,
      senderRaw: senderRaw || sender,
      senderUser,
      members,
      quotedSender,
      memberKey: (j) => (members?.keyOf ? members.keyOf(j) : j),
      memberName: (j) => (members?.nameOf ? members.nameOf(j) : jidUser(j)),
      memberMention,
      groupPictureUrl: async () => {
        try {
          if (typeof this.sock?.profilePictureUrl !== 'function') return '';
          let timer = null;
          const timeout = new Promise((resolve) => {
            timer = setTimeout(() => resolve(''), 2500);
            if (typeof timer?.unref === 'function') timer.unref();
          });
          const url = await Promise.race([this.sock.profilePictureUrl(jid, 'image'), timeout]);
          clearTimeout(timer);
          return typeof url === 'string' ? url : '';
        } catch {
          return '';
        }
      },
      isGroup,
      isPrivate: !isGroup,
      groupId,
      metadata,
      isOwner: owner,
      isAdmin: senderAdmin,
      senderIsAdmin: senderAdmin,
      botIsAdmin: botAdmin,
      chatIsGroup: isGroup,
      name: parsed.name,
      rawName: parsed.rawName,
      args: parsed.args || [],
      rest: parsed.rest || '',
      text,
      quoted,
      quotedRaw,
      quotedParticipant,
      quotedId,
      mentions: others,
      receivedAt: Date.now(),
      now: () => Date.now(),
      botName: cfg.botName,
      historyKey: `${jid}:${sender}`,
      economy: this.services.economy,
      groups: this.services.groups,
      ai: this.services.ai,
      outbound: this.services.outbound,
      runtime: this.services.runtime,
      registry: this.services.registry,
      logger: this.logger,
      access: this.services.access,
      // 1.12.0: مخزن الغياب (.غائب/.راجع)
      extra: this.services.extra,
      stickers: this.services.stickers,
      saveConfig: this.services.saveConfig,
      senderIds,
      ownerCheck,
      botJid: this.sock?.user?.id || '',
      aiLimiter: this.services.limiters.ai,
      // 1.10.23: توافق السياق مع الأوامر التي تقرأ ctx.env/ctx.fetchImpl
      // وخدمات العرض (تُستخدم في الاختبارات وقد تغيب في التشغيل الحقيقي)
      env: process.env,
      fetchImpl: typeof fetch === 'function' ? fetch : undefined,
      getCapturedViewOnce: (id) => this.services.runtime?.viewOnceVault?.getCaptured?.(id) || null,
      sendImageUrl: async (url, caption = '') => {
        try {
          if (!url) return false;
          await this.services.outbound.send(jid, { image: { url }, caption: String(caption || '').slice(0, 900) }, { quoted: msg });
          return true;
        } catch {
          return false;
        }
      },
      reply: (body, opts = {}) =>
        this.services.outbound.sendText(jid, body, {
          quoted: opts.quote === false ? null : msg,
          mentions: opts.mentions
        }),
      replyButtons: (spec, opts = {}) =>
        this.services.outbound.sendButtons(jid, spec, { quoted: msg, mentions: opts.mentions }),
      replyList: (spec) => this.services.outbound.sendList(jid, spec, { quoted: msg }),
      // replyMenuList: قائمة تفاعلية ببديل نصي كامل (قائمة الأوامر الكاملة)
      replyMenuList: (spec, fallbackText) =>
        this.services.outbound.sendListSafe(jid, spec, fallbackText, { quoted: msg }),
      downloadMedia: (which = 'quoted') =>
        self._downloadMedia({
          which,
          msg,
          jid,
          quoted,
          quotedRaw,
          quotedParticipant,
          quotedId,
          quotedFromMe
        }),
      images: this.services.images,
      sendSticker: (buffer, opts = {}) => this.services.outbound.sendSticker(jid, buffer, { quoted: msg, ...opts }),
      sendImage: (buffer, caption = '', mimetype = 'image/jpeg', opts = {}) =>
        this.services.outbound.sendImage(jid, buffer, caption, mimetype, { quoted: msg, ...opts }),
      sendVideo: (buffer, caption = '', mimetype = 'video/mp4', opts = {}) =>
        this.services.outbound.sendVideo(jid, buffer, caption, mimetype, { quoted: msg, ...opts }),
      sendAudio: (buffer, mimetype = 'audio/ogg', opts = {}) =>
        this.services.outbound.sendAudio(jid, buffer, mimetype, { quoted: msg, ...opts }),
      // sendContact: بطاقة جهة اتصال (vCard) — يستخدمها أمر «.المطور»
      sendContact: (contact = {}, opts = {}) =>
        this.services.outbound.sendContact(jid, contact, { quoted: msg, ...opts }),
      // panel: رد مُؤطَّر بأزرار تفاعلية سريعة (أو نص إذا طال عن حد الأزرار)
      panel: (title, lines, opts = {}) => {
        // الإطار بلا تذييل باسم المطوّر: التذييل (إن وجد) سطر قصير خاص بالرد
        const body = frame(title, lines, { raw: opts.raw });
        const buttons = opts.buttons || defaultButtons;
        if (body.length > 1024) {
          return this.services.outbound.sendText(jid, body, { quoted: msg, mentions: opts.mentions });
        }
        return this.services.outbound.sendButtons(
          jid,
          { body, buttons, ...(opts.footer ? { footer: opts.footer } : {}) },
          { quoted: msg, mentions: opts.mentions }
        );
      },
      // panelList: رد مُؤطَّر بقائمة تفاعلية (أقسام وخيارات)
      panelList: (title, lines, sections, opts = {}) => {
        const body = frame(title, lines, { raw: opts.raw });
        return this.services.outbound.sendList(
          jid,
          {
            title: opts.listTitle || cfg.botName,
            body: body.slice(0, 1024),
            ...(opts.footer ? { footer: opts.footer } : {}),
            buttonText: opts.buttonText || 'اختر',
            sections
          },
          { quoted: msg }
        );
      }
    };
  }

  /** آخر جواب من الذكاء الاصطناعي في هذه المحادثة (لأزرار المتابعة) */
  _lastAiAnswer(historyKey) {
    const runtime = this.services.runtime;
    const stored = runtime?.lastAi?.get?.(historyKey);
    if (stored) return String(stored).slice(0, 1800);
    const history = runtime?.aiHistory?.get?.(historyKey) || [];
    for (let i = history.length - 1; i >= 0; i -= 1) {
      if (history[i]?.role === 'assistant') return String(history[i].content || '').slice(0, 1800);
    }
    return '';
  }

  /** التعامل مع تحديثات الحالات (status@broadcast): عدّها وتفاعل اختياري */
  async _handleStatus(msg) {
    const stats = this.services.runtime?.stats;
    if (stats) stats.statusesSeen = (stats.statusesSeen || 0) + 1;
    if (!this.cfg.statusReact) return;
    const jid = msg?.key?.remoteJid;
    if (!jid || !this.sock?.sendMessage) return;
    try {
      await this.sock.sendMessage(jid, {
        react: { text: String(this.cfg.statusEmoji || '🔥').slice(0, 8), key: msg.key }
      });
    } catch (err) {
      this.logger?.debug?.({ err: err?.message }, 'تعذّر التفاعل مع الحالة');
    }
  }

  async _safeSend(jid, text, quoted) {
    try {
      await this.services.outbound.sendText(jid, text, { quoted });
    } catch {
      // تجاهل
    }
  }

  /** 1.12.0: حذف رسالة بصمت (إن كان البوت مشرفًا) */
  async _deleteMessageSafe(jid, key) {
    if (!key) return false;
    try {
      if (typeof this.services.outbound?.deleteMessage === 'function') {
        await this.services.outbound.deleteMessage(jid, key);
        return true;
      }
      if (typeof this.sock?.sendMessage === 'function') {
        await this.sock.sendMessage(jid, { delete: key });
        return true;
      }
    } catch {
      // الحذف تحسيني
    }
    return false;
  }

  /** 1.12.0: يرسل سؤال كابتشا لعضو جديد ويضبط مؤقت الطرد */
  async _issueCaptcha(groupId, memberJid, name = '') {
    const q = buildCaptchaQuestion();
    const ckey = groupId + ':' + memberJid;
    const old = this.captcha.get(ckey);
    if (old?.timer) clearTimeout(old.timer);
    const mention = name ? name + ' (@' + jidUser(memberJid) + ')' : '@' + jidUser(memberJid);
    const entry = {
      jid: memberJid,
      mention,
      name,
      q: q.text,
      answer: q.answer,
      tries: 3,
      timer: null
    };
    entry.timer = setTimeout(() => {
      const cur = this.captcha.get(ckey);
      if (!cur || cur !== entry) return;
      this.captcha.delete(ckey);
      this._kickForCaptcha(groupId, entry).catch(() => {});
    }, 60000);
    entry.timer.unref?.();
    this.captcha.set(ckey, entry);
    try {
      await this.services.outbound.sendText(
        groupId,
        '🔐 تحقق العضوية\nأجب على السؤال خلال 60 ثانية: ' + q.text + ' = ؟\nعندك 3 محاولات.',
        { mentions: [memberJid] }
      );
    } catch {
      // إرسال الكابتشا تحسيني
    }
  }

  /** 1.12.0: طرد عضو لم يجتز الكابتشا (إن كان البوت مشرفًا) */
  async _kickForCaptcha(groupId, entry) {
    const meta = await this._groupMetadata(groupId, { fresh: true });
    const botJid = this.sock?.user?.id || '';
    if (!meta || !isBotAdmin(meta, botJid)) return;
    try {
      await this.sock.groupParticipantsUpdate(groupId, [entry.jid], 'remove');
      await this.services.outbound
        .sendText(groupId, '⌛ ' + entry.mention + ' ما جاوب على التحقق وتم طرده.', { mentions: [entry.jid] })
        .catch(() => {});
    } catch (err) {
      this.logger?.warn?.({ err: err?.message }, 'تعذّر طرد عضو لم يجتز الكابتشا');
    }
  }

  /** 1.12.0: يضيف رسالة لعدّاد الملخص اليومي للمجموعة ويشغّل المؤقت */
  _recordDigest(jid, userKey) {
    const tz = this.cfg?.timezone || 'Asia/Aden';
    const { dateKey } = adenDateTimeParts(Date.now(), tz);
    let state = this.digest.get(jid);
    if (!state || state.date !== dateKey) {
      state = { date: dateKey, sentDate: null, total: 0, users: new Map() };
      this.digest.set(jid, state);
    }
    state.total += 1;
    state.users.set(userKey, (state.users.get(userKey) || 0) + 1);
    this._ensureDigestTimer();
  }

  _ensureDigestTimer() {
    if (this.digestTimer) return;
    this.digestTimer = setInterval(() => {
      this.runDailyDigests().catch(() => {});
    }, 5 * 60 * 1000);
    this.digestTimer.unref?.();
  }

  /** 1.12.0: يرسل الملخص اليومي للمجموعات المفعّلة آخر اليوم (بعد 23:00 بتوقيت عدن) */
  async runDailyDigests(now = Date.now()) {
    const tz = this.cfg?.timezone || 'Asia/Aden';
    const { dateKey, hour } = adenDateTimeParts(now, tz);
    if (hour < 23) return 0;
    let sent = 0;
    for (const [jid, state] of this.digest.entries()) {
      if (state.sentDate === dateKey || !state.total) continue;
      const settings = this.services.groups?.get?.(jid);
      if (!settings?.dailyDigest) continue;
      const top = [...state.users.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([u, count]) => ({
          name: this.pushNames?.get?.(u) || jidUser(u),
          count
        }));
      const body = formatDailyDigest({ dateKey, total: state.total, top });
      try {
        await this.services.outbound.sendText(jid, body);
        state.sentDate = dateKey;
        sent += 1;
      } catch {
        // نعيد المحاولة في الدورة القادمة
      }
    }
    return sent;
  }

  /** 1.12.0: مضاد الغزو — يسجل الداخلين ويرجع true إن كان يجب تجاهلهم (غزو نشط) */
  async _handleRaidOnJoin({ id, participants = [], botAdmin = false }) {
    const rt = this.services.runtime;
    if (!rt) return false;
    if (!(rt.raidState instanceof Map)) rt.raidState = new Map();
    const now = Date.now();
    const entry = rt.raidState.get(id) || { times: [], lockedUntil: 0 };
    if (entry.lockedUntil && now < entry.lockedUntil) {
      if (botAdmin) {
        for (const p of participants) {
          const raw = typeof p === 'string' ? p : p?.id || p?.lid || p?.phoneNumber;
          if (!raw) continue;
          try {
            await this.sock.groupParticipantsUpdate(id, [raw], 'remove');
          } catch {
            // نتجاهل فشل الطرد
          }
        }
        await this._safeSend(id, '🚨 غزو نشط — تم طرد الداخلين الجدد مؤقتًا. المشرف يكتب .فك_الغزو لإلغاء القفل.');
      }
      return true;
    }
    const additions = Array.from({ length: Math.max(1, participants.length || 1) }, () => now);
    entry.times = [...(entry.times || []).filter((t) => now - t < 10000), ...additions];
    entry.lockedUntil = 0;
    if (entry.times.length >= 5) {
      entry.lockedUntil = now + 120000;
      rt.raidState.set(id, entry);
      if (botAdmin && typeof this.sock?.groupSettingUpdate === 'function') {
        try {
          await this.sock.groupSettingUpdate(id, 'announcement');
        } catch {
          // قفل المجموعة تحسيني
        }
      }
      if (botAdmin) {
        for (const p of participants) {
          const raw = typeof p === 'string' ? p : p?.id || p?.lid || p?.phoneNumber;
          if (!raw) continue;
          try {
            await this.sock.groupParticipantsUpdate(id, [raw], 'remove');
          } catch {
            // نتجاهل فشل الطرد
          }
        }
      }
      await this._safeSend(
        id,
        '🚨 تم رصد غزو (دخول مجموعة دفعة واحدة) — تم قفل المجموعة مؤقتًا. المشرفون يكتبون .فك_الغزو لإلغاء القفل.'
      );
      return true;
    }
    rt.raidState.set(id, entry);
    return false;
  }

  async _enforceAntilink({ msg, jid, sender, settings, botAdmin, members = null }) {
    if (!botAdmin) return; // لا نستطيع الحذف أو الطرد بدون صلاحية مشرف
    const outbound = this.services.outbound;
    const economy = this.services.economy;
    try {
      await outbound.deleteMessage(jid, msg.key);
    } catch {
      // تجاهل
    }
    if (settings.antilinkAction === 'delete') return;
    const memberKey = members?.keyOf ? members.keyOf(sender) || sender : sender;
    const warns = economy.addWarn(jid, memberKey);
    const max = settings.warnsToKick || 3;
    const mm = members?.mentionOf ? members.mentionOf(memberKey) : { text: `@${jidUser(sender)}`, jids: [sender] };
    await outbound.sendText(
      jid,
      `🚫 الروابط ممنوعة يا ${mm.text}. تحذير ${warns}/${max}`,
      { mentions: mm.jids }
    ).catch(() => {});
    if (settings.antilinkAction === 'kick' && warns >= max) {
      try {
        await this.sock.groupParticipantsUpdate(jid, [sender], 'remove');
      } catch (err) {
        this.logger?.warn?.({ err: err?.message }, 'فشل طرد عضو');
      }
    }
  }

  /** استدعها من حدث messages.delete */
  async onDelete(event = {}) {
    for (const key of event.keys || []) {
      await this.onRevoke(key);
    }
  }

  /** استدعها من messages.update أيضاً */
  async onUpdate(updates = []) {
    for (const u of updates) {
      const proto = u?.update?.message?.protocolMessage || u?.update?.message?.protocolMessage;
      if (proto?.key) await this.onRevoke(proto.key);
    }
  }

  async onRevoke(key) {
    if (!key || !key.id) return;
    const cached = this.replyCache.get(key.id);
    if (!cached || !cached.isGroup) return;
    const jid = key.remoteJid || cached.jid;
    if (!jid || !jid.endsWith('@g.us')) return;
    const settings = this.services.groups.get(jid);
    if (!settings.revealDeleted) return;
    const text = cached.text ? cached.text : '[وسائط محذوفة]';
    try {
      const meta = await this._groupMetadata(jid);
      const members = createMemberDirectory({ metadata: meta, pushNames: this.pushNames });
      const mm = members.mentionOf(cached.sender);
      await this.services.outbound.sendText(
        jid,
        `🗑️ رسالة محذوفة من ${mm.text}:\n${text}`,
        { mentions: mm.jids }
      );
    } catch (err) {
      this.logger?.debug?.({ err: err?.message }, 'فشل إرسال كشف المحذوف');
    }
  }

  /** اسم العرض لعضو جديد: من حدث المشاركين، أو آخر pushName محفوظ، أو الرقم */
  _memberName(jid, participant, members = null) {
    const p = participant && typeof participant === 'object' ? participant : null;
    const fromEvent = p && (p.notify || p.name || p.pushName);
    if (fromEvent) return String(fromEvent);
    const rec = members?.resolve ? members.resolve(jid) : null;
    if (rec?.name) return String(rec.name);
    const cached = this.pushNames?.get?.(jid) || (rec?.ids || []).map((id) => this.pushNames?.get?.(id)).find(Boolean);
    if (cached) return String(cached);
    if (rec?.phone) return jidUser(rec.phone);
    if (/@s\.whatsapp\.net$/i.test(String(jid))) return jidUser(jid);
    return 'عضو';
  }

  /** رابط صورة العضو إن توفرت (لصورة الترحيب welcome2) — بمهلة قصيرة */
  async _profilePicture(jid) {
    try {
      if (typeof this.sock?.profilePictureUrl !== 'function') return '';
      let timer = null;
      const timeout = new Promise((resolve) => {
        timer = setTimeout(() => resolve(''), 2500);
        if (typeof timer?.unref === 'function') timer.unref();
      });
      const url = await Promise.race([this.sock.profilePictureUrl(jid, 'image'), timeout]);
      clearTimeout(timer);
      return typeof url === 'string' ? url : '';
    } catch {
      return '';
    }
  }

  async onParticipants({ id, participants = [], action }) {
    if (!id || !id.endsWith('@g.us')) return;
    const isAdd = action === 'add';
    const isRemove = action === 'remove';
    if (!isAdd && !isRemove) return;
    // 1.10.23: حماية البوت — إذا أُخرج البوت من المجموعة نسجّل فقط ولا نعيد إضافته
    // (بطلب المالك: لو انطرد بأي طريقة خلاص عادي ولا يعيد إضافة نفسه تلقائيًا)
    if (isRemove) {
      const botIds = [...botIdentifiers(this.sock?.user || {}), ...getBotIdentity(), this.sock?.user?.id || ''].filter(Boolean);
      const botRemoved = (participants || []).some((p) => {
        const raw = typeof p === 'string' ? p : p?.id || p?.lid || p?.phoneNumber;
        if (!raw) return false;
        return botIds.some((b) => sameUser(b, raw));
      });
      if (botRemoved) {
        this.logger?.warn?.({ group: id }, 'تم إخراج البوت من المجموعة — لن يعيد إضافة نفسه');
        return;
      }
    }
    const settings = this.services.groups.get(id);
    // اسم المجموعة وعدد الأعضاء لصورة الترحيب welcome2 (تُقرأ مرة لكل حدث)
    const meta = await this._groupMetadata(id);
    const botJid = this.sock?.user?.id || '';
    const botAdmin = meta ? isBotAdmin(meta, botJid) : false;

    // 1.12.0: مضاد الغزو عند الدخول الجماعي
    if (isAdd && settings.antiRaid) {
      const blocked = await this._handleRaidOnJoin({ id, participants, botAdmin });
      if (blocked) return;
    }

    const shouldGreet = isAdd ? Boolean(settings.welcome) : Boolean(settings.goodbye);
    const shouldCaptcha = isAdd && Boolean(settings.captcha);
    if (!shouldGreet && !shouldCaptcha) return;
    const template = isAdd
      ? settings.welcomeText || 'أهلًا {name}'
      : settings.goodbyeText || 'مع السلامة {name} 👋';
    let groupName = meta?.subject || '';
    let memberCount = participants.length;
    if (Array.isArray(meta?.participants) && meta.participants.length) {
      memberCount = meta.participants.length;
    }
    const baseMembers = createMemberDirectory({ metadata: meta, pushNames: this.pushNames });

    if (shouldGreet) for (const p of participants) {
      const rawJid = typeof p === 'string' ? p : (p.id || p.lid || p.phoneNumber);
      if (!rawJid) continue;
      const members = createMemberDirectory({ metadata: meta, pushNames: this.pushNames, extra: [p] });
      const rec = members.resolve(rawJid);
      const jid = rec.key || rawJid;
      const mm = members.mentionOf(jid);
      const name = this._memberName(jid, p, members) || rec.name || baseMembers.nameOf(jid);
      if (p && typeof p === 'object') {
        const eventName = p.notify || p.name || p.pushName;
        if (eventName) {
          for (const id of [rawJid, jid, ...(rec.ids || [])]) if (id) this.pushNames.set(id, String(eventName).slice(0, 60));
        }
      }
      const nameTag = mm.text;
      const text = String(template).replace(/\{name\}/g, nameTag);

      // ترحيب الأعضاء الجدد: صورة welcome2 من Dazai API مع منشن العضو
      if (isAdd) {
        try {
          const avatar = await this._profilePicture(jid);
          const image = await buildWelcomeImage(
            { cfg: this.cfg },
            { name: this._memberName(jid, p), group: groupName, count: memberCount, avatar },
          );
          if (image.ok) {
            await this.services.outbound.sendImage(
              id,
              image.buffer,
              text,
              image.contentType || 'image/png',
              { mentions: mm.jids.length ? mm.jids : [jid] },
            );
            continue;
          }
        } catch (err) {
          this.logger?.warn?.({ err: err?.message }, 'فشل إرسال صورة الترحيب');
        }
      }

      try {
        await this.services.outbound.sendText(id, text, { mentions: mm.jids.length ? mm.jids : [jid] });
      } catch (err) {
        this.logger?.warn?.({ err: err?.message }, isAdd ? 'فشل إرسال الترحيب' : 'فشل إرسال الوداع');
      }
    }

    // 1.12.0: كابتشا الأعضاء الجدد (.تحقق)
    if (shouldCaptcha) {
      const botIds = [...botIdentifiers(this.sock?.user || {}), ...getBotIdentity()].filter(Boolean);
      const added = [];
      for (const p of participants) {
        const rawJid = typeof p === 'string' ? p : (p.id || p.lid || p.phoneNumber);
        if (!rawJid) continue;
        const members = createMemberDirectory({ metadata: meta, pushNames: this.pushNames, extra: [p] });
        const rec = members.resolve(rawJid);
        const jidKey = rec.key || rawJid;
        if (botIds.some((b) => sameUser(b, jidKey))) continue;
        const name = this._memberName(jidKey, p, members) || rec.name || '';
        added.push({ jidKey, name });
      }
      for (const m of added) await this._issueCaptcha(id, m.jidKey, m.name);
    }
  }

  /** يحفظ وسائط «العرض مرة واحدة» تلقائيًا في مخزن الصور (إعداد المالك) */
  async _autoSaveViewOnce({ msg, jid, sender }) {
    const store = this.services.images;
    if (!store) return null;
    const info = extractViewOnceMedia(msg.message);
    if (!info || (info.kind !== 'image' && info.kind !== 'video')) return null;
    const dl = await this._downloadMedia({ which: 'message', msg, jid });
    if (!dl?.buffer) return null;
    const mimetype = String(info.media?.mimetype || (info.kind === 'video' ? 'video/mp4' : 'image/jpeg')).toLowerCase();
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    const saved = store.save(`عرض_${stamp}`, dl.buffer, { mimetype, savedBy: sender, auto: true });
    if (saved?.ok) {
      this.logger?.debug?.({ name: `عرض_${stamp}`, size: dl.buffer.length }, 'حُفظت وسائط عرض مرة واحدة تلقائيًا');
    }
    return saved;
  }

  async _downloadMedia({ which, msg, jid, quoted, quotedRaw, quotedParticipant, quotedId, quotedFromMe = false }) {
    let target = null;
    if (which === 'quoted') {
      // الرسالة المردود عليها: مفتاحها الأصلي من contextInfo (id وparticipant)،
      // لا مفتاح رسالة الأمر، ونُبقي غلاف viewOnce كما وصل ليقرأه Baileys.
      target = buildQuotedMediaTarget({
        jid,
        quotedMessage: quotedRaw || quoted,
        quotedId,
        quotedParticipant,
        fromMe: quotedFromMe
      });
    } else {
      target = buildOwnMediaTarget(msg);
    }
    if (!target) return null;
    return downloadTargetMedia({
      target,
      download: (waMessage) => downloadMediaMessage(waMessage, 'buffer', {}, { logger: this.logger }),
      updateMedia:
        typeof this.sock?.updateMediaMessage === 'function'
          ? (waMessage) => this.sock.updateMediaMessage(waMessage)
          : null,
      maxBytes: this.cfg.limits.maxMediaBytes,
      logger: this.logger
    });
  }
}

export { extractTargetJid };
