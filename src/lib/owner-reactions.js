/**
 * ملف: src/lib/owner-reactions.js
 * الوظيفة (1.10.26): تفاعل البوت على كل رسالة يرسلها المالك من حسابه،
 * بإيموجي متنوّعة (عشوائية من قائمة جميلة) — يُشغّل/يُوقف بأمر «.تفاعل».
 * لا يتفاعل مع رسائل البوت نفسه ولا مع الحالات ولا رسائل البروتوكول.
 */
import { ownerReactionsEnabled } from '../data/reactions.js';

/** إيموجيات التفاعل المتنوّعة على رسائل المالك */
export const OWNER_REACTION_EMOJIS = ['❤️', '🔥', '✨', '👏', '💯', '😍', '🙌', '💚', '🌹', '⚡', '🎯', '🌟', '😎', '🫶', '💫', '🕊️'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** يختار إيموجي عشوائيًا (rng قابل للاستبدال للاختبار) */
export function pickOwnerEmoji(rng = Math.random) {
  const i = Math.floor(rng() * OWNER_REACTION_EMOJIS.length) % OWNER_REACTION_EMOJIS.length;
  return OWNER_REACTION_EMOJIS[i];
}

/**
 * يتفاعل مع رسائل المالك الواردة في upsert.
 * @param {{ sendMessage: Function }} sock
 * @param {{ messages?: any[], type?: string }} upsert
 * @param {{ isOwn?: (id: string) => boolean, logger?: any, rng?: () => number, delayMs?: number }} [opts]
 * @returns {Promise<string[]>} الإيموجيات التي أُرسلت
 */
export async function reactToOwnerMessages(sock, upsert, opts = {}) {
  const { isOwn = () => false, logger = null, rng = Math.random, delayMs = 700 } = opts;
  const type = upsert?.type;
  if (type && type !== 'notify' && type !== 'append') return [];
  if (!ownerReactionsEnabled()) return [];
  if (!sock || typeof sock.sendMessage !== 'function') return [];
  const sent = [];
  for (const msg of upsert?.messages || []) {
    const key = msg?.key;
    if (!key?.fromMe || !key?.id || !key?.remoteJid) continue;
    if (key.remoteJid === 'status@broadcast') continue;
    if (msg?.message?.protocolMessage) continue;
    if (isOwn(key.id)) continue;
    const emoji = pickOwnerEmoji(rng);
    try {
      if (delayMs > 0) await sleep(delayMs);
      await sock.sendMessage(key.remoteJid, { react: { text: emoji, key } });
      sent.push(emoji);
    } catch (err) {
      logger?.debug?.({ err: err?.message }, 'تعذّر التفاعل على رسالة المالك');
    }
  }
  return sent;
}
