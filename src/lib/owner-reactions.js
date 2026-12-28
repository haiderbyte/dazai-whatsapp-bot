/**
 * ملف: src/lib/owner-reactions.js
 * الوظيفة (1.11.1): تفاعل البوت على كل رسالة يرسلها المالك من رقمه —
 * نص، صورة، فيديو، ملصق، صوت، ملف، وأي نوع آخر — وليس الأوامر فقط.
 * المالك يُكتشف بمطابقة معرّفات المرسل مع قائمة المالكين (cfg.owners) مثل
 * handler.js تمامًا (يدعم @lid وsenderPn/participantAlt)، مع دعم حالة
 * تشغيل البوت على رقم المالك نفسه (key.fromMe) إن كان رقم البوت في القائمة.
 * الإيموجي عشوائية من قائمة كبيرة (80+) ولا يتكرر نفس الإيموجي مرتين متتاليتين.
 * يُشغّل/يُوقف بأمر «.تفاعل تشغيل|ايقاف». لا يتفاعل مع رسائل البوت نفسه
 * ولا الحالات ولا البروتوكول ولا التفاعلات ولا رسائل الأوامر (لها تفاعلها).
 */
import { ownerReactionsEnabled } from '../data/reactions.js';
import { matchOwner, senderIdentifiers } from './permissions.js';

/** إيموجيات التفاعل المتنوّعة على رسائل المالك (80+) */
export const OWNER_REACTION_EMOJIS = [
  '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💖',
  '💗', '💓', '💞', '💕', '💘', '💝', '💟', '❤️‍🔥', '❤️‍🩹', '💔',
  '🔥', '✨', '⭐', '🌟', '💫', '⚡', '☄️', '💥', '🎯', '🏆',
  '🥇', '🎉', '🎊', '🎁', '🎈', '🌹', '🌺', '🌻', '🌸', '🌼',
  '🌷', '🪷', '🍀', '🌈', '☀️', '🌤️', '🌙', '🪐', '🦋', '🕊️',
  '🐝', '🦄', '😍', '🥰', '😎', '🤩', '🥳', '😊', '🙌', '👏',
  '👍', '💪', '🫶', '🤝', '🙏', '💯', '✅', '🎵', '🎶', '🚀',
  '🌊', '🍕', '🍩', '🍫', '☕', '🍵', '🎮', '📸', '🧿', '👑',
  '💎', '🌍'
];

/** آخر إيموجي أُرسل (لمنع التكرار المتتالي) */
let lastOwnerEmoji = '';
/** آخر معرّفات الرسائل التي تفاعلنا معها (منع تكرار نفس الرسالة) */
const reactedIds = new Set();
const MAX_REMEMBERED_IDS = 500;

/** تصفير حالة التفاعل (للاختبارات) */
export function resetOwnerReactionState() {
  lastOwnerEmoji = '';
  reactedIds.clear();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** يفكّ أغلفة الرسالة (ephemeral/viewOnce/documentWithCaption/deviceSent) */
export function unwrapOwnerMessage(message) {
  let m = message;
  for (let i = 0; i < 6 && m && typeof m === 'object'; i += 1) {
    const inner =
      m.ephemeralMessage?.message ||
      m.viewOnceMessage?.message ||
      m.viewOnceMessageV2?.message ||
      m.viewOnceMessageV2Extension?.message ||
      m.documentWithCaptionMessage?.message ||
      m.deviceSentMessage?.message ||
      null;
    if (!inner) break;
    m = inner;
  }
  return m || null;
}

/**
 * نوع رسالة المالك بعد فكّ الأغلفة: text/image/video/sticker/audio/document
 * أو other لأي نوع آخر (موقع، جهة اتصال، استفتاء…).
 * يرجع null إذا ما فيها محتوى قابل للتفاعل (بروتوكول/تفاعل/فارغة).
 */
export function ownerMessageKind(message) {
  const m = unwrapOwnerMessage(message);
  if (!m) return null;
  if (m.protocolMessage) return 'protocol';
  if (m.reaction) return 'reaction';
  if (m.conversation || m.extendedTextMessage) return 'text';
  if (m.imageMessage) return 'image';
  if (m.videoMessage || m.ptvMessage) return 'video';
  if (m.stickerMessage) return 'sticker';
  if (m.audioMessage) return 'audio';
  if (m.documentMessage) return 'document';
  const keys = Object.keys(m).filter(
    (k) => !['messageContextInfo', 'senderKeyDistributionMessage', 'deviceListMetadata'].includes(k)
  );
  return keys.length ? 'other' : null;
}

/** هل الرسالة أمر/قائمة (لها تفاعل الأوامر الخاص فلا نتفاعل معها هنا)؟ */
export function isCommandLike(message, prefixes = []) {
  const m = unwrapOwnerMessage(message) || {};
  if (
    m.buttonsResponseMessage ||
    m.listResponseMessage ||
    m.templateButtonReplyMessage ||
    m.interactiveResponseMessage
  ) {
    return true;
  }
  const text = String(m.conversation || m.extendedTextMessage?.text || '').trim();
  if (!text) return false;
  const list = (Array.isArray(prefixes) && prefixes.length ? prefixes : ['.', '!', '/']).map(String);
  return list.some((p) => p && text.startsWith(p));
}

/** يحوّل رسالة وارِدة إلى معرّفات المرسل (نفس منطق handler.js) */
export function ownerSenderIdentifiers(msg) {
  const key = msg?.key || {};
  const jid = String(key.remoteJid || '');
  const isGroup = jid.endsWith('@g.us');
  const participant = isGroup ? key.participant || msg?.participant : jid;
  return senderIdentifiers({ jid, participant, message: msg });
}

/** هل هذه الرسالة أرسلها المالك؟ (جديدة أو قديمة) */
export function isOwnerMessage(msg, { owners = [], sock = null } = {}) {
  const key = msg?.key || {};
  const list = Array.isArray(owners) ? owners : owners ? [owners] : [];
  if (!list.length) return false;
  if (key.fromMe) {
    // البوت على رقم المالك نفسه: كل ما يرسله من هاتفه fromMe — نتحقق أن حساب البوت في قائمة المالكين
    const botIds = [sock?.user?.id, sock?.user?.lid, sock?.user?.phoneNumber, sock?.user?.jid].filter(Boolean);
    return matchOwner(list, botIds).isOwner;
  }
  return matchOwner(list, ownerSenderIdentifiers(msg)).isOwner;
}

/**
 * يختار إيموجي عشوائيًا من القائمة مع تجنّب آخر إيموجي أُرسل.
 * @param {() => number} rng
 * @param {string} [avoid] إيموجي لا نكرره
 */
export function pickOwnerEmoji(rng = Math.random, avoid = '') {
  const pool = OWNER_REACTION_EMOJIS;
  const candidates = avoid ? pool.filter((e) => e !== avoid) : pool;
  const list = candidates.length ? candidates : pool;
  const raw = Number(rng());
  const r = Number.isFinite(raw) && raw >= 0 ? raw : 0;
  const i = Math.floor(r * list.length) % list.length;
  return list[i];
}

/**
 * يتفاعل مع كل رسالة يرسلها المالك (نص/صورة/فيديو/ملصق/صوت/ملف…).
 * @param {{ sendMessage: Function, user?: object }} sock
 * @param {{ messages?: any[], type?: string }} upsert
 * @param {{ owners?: string[]|string, prefixes?: string[], isOwn?: (id: string) => boolean, logger?: any, rng?: () => number, delayMs?: number }} [opts]
 * @returns {Promise<string[]>} الإيموجيات التي أُرسلت
 */
export async function reactToOwnerMessages(sock, upsert, opts = {}) {
  const {
    owners = [],
    prefixes = [],
    isOwn = () => false,
    logger = null,
    rng = Math.random,
    delayMs = 600
  } = opts;
  const type = upsert?.type;
  if (type && type !== 'notify' && type !== 'append') return [];
  if (!ownerReactionsEnabled()) return [];
  if (!sock || typeof sock.sendMessage !== 'function') return [];
  const ownerList = Array.isArray(owners) ? owners : owners ? [owners] : [];
  if (!ownerList.length) return [];
  const sent = [];
  for (const msg of upsert?.messages || []) {
    const key = msg?.key;
    if (!key?.id || !key?.remoteJid) continue;
    const jid = String(key.remoteJid);
    if (jid === 'status@broadcast' || jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) continue;
    if (isOwn(key.id)) continue;
    const kind = ownerMessageKind(msg.message);
    if (!kind || kind === 'protocol' || kind === 'reaction') continue;
    if (!isOwnerMessage(msg, { owners: ownerList, sock })) continue;
    if (isCommandLike(msg.message, prefixes)) continue;
    if (reactedIds.has(key.id)) continue;
    reactedIds.add(key.id);
    while (reactedIds.size > MAX_REMEMBERED_IDS) reactedIds.delete(reactedIds.values().next().value);
    const emoji = pickOwnerEmoji(rng, lastOwnerEmoji);
    lastOwnerEmoji = emoji;
    try {
      if (delayMs > 0) await sleep(delayMs);
      const reactKey = { ...key, fromMe: Boolean(key.fromMe) };
      if (jid.endsWith('@g.us') && !reactKey.participant) {
        const me = sock.user?.id || sock.user?.lid;
        if (me) reactKey.participant = me;
      }
      await sock.sendMessage(jid, { react: { text: emoji, key: reactKey } });
      sent.push(emoji);
    } catch (err) {
      logger?.debug?.({ err: err?.message, kind }, 'تعذّر التفاعل على رسالة المالك');
    }
  }
  return sent;
}
