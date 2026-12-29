/**
 * ملف: src/plugins/broadcast.js
 * الوظيفة: أمر «.نشر» — البث القوي للمالك فقط: يرسل الرسالة لكل المحادثات
 *         (المجموعات والخاصة) على دفعات من 100، مع منشن مخفي لأعضاء المجموعات
 *         (حرف غير مرئي + mentions لكل المشاركين)، وإعادة محاولة للفاشل،
 *         وتقارير تقدّم أثناء الإرسال ثم تقرير نهائي بالإحصائيات.
 *         (يُبقي «.بث»/«.اذاعه» في world.js كالبث العادي القديم للمجموعات.)
 * إضافة 1.10.15 (طلب المالك).
 */

import { DIVIDER, kv } from '../lib/frames.js';
import { formatNumber } from '../lib/text.js';
import { attachVerifiedContext, buildVerifiedQuote, normalizeUserJid, verifiedQuoteContext } from '../lib/verified-quote.js';

export const BROADCAST_BATCH_SIZE = 100;
export const BROADCAST_MAX_CHATS = 2000;
/** حرف غير مرئي (U+200B) يُضاف لنص منشن المجموعة المخفي */
export const HIDDEN_CHAR = '\u200B';

/** يقسّم قائمة إلى دفعات بحجم ثابت */
export function chunkList(list = [], size = BROADCAST_BATCH_SIZE) {
  const n = Math.max(1, Number(size) || BROADCAST_BATCH_SIZE);
  const out = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}

/** معرّفات مشاركي المجموعة (p.id) لإرسال منشن مخفي */
export function participantIds(metadata) {
  return (metadata?.participants || [])
    .map((p) => (typeof p === 'string' ? p : p?.id || p?.lid || p?.phoneNumber))
    .filter(Boolean)
    .map(String);
}

/**
 * يجمع أهداف النشر: المجموعات (مع مشاركيها) + المحادثات الخاصة المعروفة،
 * بحد أقصى 2000 محادثة.
 */
export async function collectBroadcastTargets(ctx, { maxChats = BROADCAST_MAX_CHATS } = {}) {
  const sock = ctx.sock || {};
  const runtime = ctx.runtime || {};
  const targets = [];
  const seen = new Set();
  let groups = {};
  if (typeof sock.groupFetchAllParticipating === 'function') {
    groups = (await sock.groupFetchAllParticipating()) || {};
  }
  for (const [jid, meta] of Object.entries(groups)) {
    if (!jid || !jid.endsWith('@g.us') || seen.has(jid)) continue;
    seen.add(jid);
    targets.push({ jid, isGroup: true, participants: participantIds(meta) });
  }
  const known = new Set();
  const storeChats = sock?.store?.chats;
  if (storeChats && typeof storeChats === 'object') {
    for (const jid of Object.keys(storeChats)) if (jid) known.add(jid);
  }
  if (runtime.chats && typeof runtime.chats[Symbol.iterator] === 'function') {
    for (const jid of runtime.chats) if (jid) known.add(jid);
  }
  for (const jid of known) {
    if (!jid || seen.has(jid)) continue;
    if (jid.endsWith('@g.us') || jid.endsWith('@broadcast') || jid === 'status@broadcast') continue;
    seen.add(jid);
    targets.push({ jid, isGroup: false, participants: [] });
  }
  return targets.slice(0, Math.max(1, Number(maxChats) || BROADCAST_MAX_CHATS));
}

/** يرسل رسالة لهدف واحد مع محاولة ثانية عند الفشل */
async function sendToTarget(ctx, target, message) {
  const content = target.isGroup
    ? { text: `${message}\n${HIDDEN_CHAR}`, mentions: target.participants }
    : { text: message };
  const attempt = async () => {
    if (ctx.outbound?.send) return ctx.outbound.send(target.jid, content, target.isGroup ? { noVerify: false } : {});
    // مسار احتياطي (بلا طابور الإرسال): نفس اقتباس DAZAI VERIFIED داخل المحتوى
    const now = Date.now();
    const participant = normalizeUserJid(ctx.botJid || ctx.sock?.user?.id) || '0@s.whatsapp.net';
    const contextInfo = verifiedQuoteContext(now, participant);
    if (target.isGroup && target.participants.length) contextInfo.mentionedJid = [...target.participants];
    const payload = attachVerifiedContext(content, contextInfo);
    return ctx.sock.sendMessage(target.jid, payload, { quoted: buildVerifiedQuote(now) });
  };
  try {
    await attempt();
    return true;
  } catch {
    try {
      await new Promise((r) => setTimeout(r, 700));
      await attempt();
      return true;
    } catch {
      return false;
    }
  }
}

export const broadcastCommands = [
  {
    id: 'broadcastStrong',
    name: 'نشر',
    aliases: ['بث_قوي', 'نشر_عام', 'اذاعه_قويه', 'broadcast_all'],
    category: 'owner',
    ownerOnly: true,
    description: 'بث قوي من المالك لكل المحادثات بدفعات 100 مع منشن مخفي وتقارير تقدّم',
    usage: '.نشر <الرسالة>',
    async run(ctx) {
      const message = String(ctx.rest || '').trim();
      if (!message) return ctx.reply('اكتب الرسالة بعد الأمر: .نشر <الرسالة>');
      if (typeof ctx.sock?.groupFetchAllParticipating !== 'function') {
        return ctx.reply('جلب قائمة المجموعات غير متاح حاليًا.');
      }
      let targets = [];
      try {
        targets = await collectBroadcastTargets(ctx);
      } catch {
        return ctx.reply('تعذّر جلب قائمة المحادثات.');
      }
      if (!targets.length) return ctx.reply('ما فيه محادثات يرسل لها البوت.');
      const total = targets.length;
      const batches = chunkList(targets, BROADCAST_BATCH_SIZE);
      const startedAt = Date.now();
      let sent = 0;
      let failed = 0;
      let done = 0;
      const body = `📣 رسالة من المطوّر:\n${message}`;
      for (let b = 0; b < batches.length; b += 1) {
        const batch = batches[b];
        for (const target of batch) {
          const ok = await sendToTarget(ctx, target, body);
          if (ok) sent += 1;
          else failed += 1;
          done += 1;
        }
        try {
          if (ctx.outbound?.sendText) {
            await ctx.outbound.sendText(
              ctx.jid,
              `📣 تقدّم النشر: ${formatNumber(done)}/${formatNumber(total)} (دفعة ${b + 1}/${batches.length})`,
              {}
            );
          }
        } catch {
          // تقرير التقدّم اختياري
        }
      }
      const seconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      return ctx.panel('📣 نتيجة النشر', [
        kv('المحادثات', formatNumber(total)),
        kv('أُرسلت', formatNumber(sent)),
        kv('فشلت', formatNumber(failed)),
        kv('الدفعات', `${batches.length} (كل دفعة ${BROADCAST_BATCH_SIZE})`),
        kv('المدة', `${formatNumber(seconds)} ثانية`),
        DIVIDER,
        `الرسالة: ${message.slice(0, 160)}`
      ], {
        buttons: [{ id: 'cmd:menu', text: '📋 الأوامر' }]
      });
    }
  }
];
