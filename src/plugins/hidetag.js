/**
 * ملف: src/plugins/hidetag.js
 * الوظيفة: أمر «.مخفي» (1.10.15) — منشن مخفي لكل أعضاء المجموعة عبر
 *         generateWAMessageFromContent + relayMessage مع mentions = p.id
 *         واقتباس DAZAI VERIFIED، ومع الرد على صورة/فيديو يرسل الوسائط بالكابشن.
 */
import { downloadMediaMessage, generateWAMessageFromContent } from '../lib/baileys.js';
import { verifiedQuoteContext } from '../lib/verified-quote.js';
import { openQuotedWithBaileys } from './images.js';
import { groupMentionTargets } from './tagall.js';

const adminGuard = { groupOnly: true, adminOnly: true };

/**
 * يبني محتوى رسالة «المنشن المخفي» (extendedTextMessage) مع mentionedJid
 * لكل المشاركين واقتباس DAZAI VERIFIED — يُرسل عبر relayMessage.
 */
export function buildHidetagMessage(text, participants = [], now = Date.now(), participant = '0@s.whatsapp.net') {
  return {
    extendedTextMessage: {
      text: String(text ?? ''),
      contextInfo: {
        mentionedJid: [...participants],
        ...verifiedQuoteContext(now, participant)
      }
    }
  };
}

export const hideTagCommand = {
    id: 'hideTag',
    name: 'مخفي',
    aliases: ['همسه', 'منشن_مخفي', 'مخفي', 'اخفاء', 'hidetag'],
    category: 'admin',
    description: 'رسالة بمنشن مخفي لكل الأعضاء',
    usage: '.همسه تنبيه خفي',
    ...adminGuard,
    async run(ctx) {
      // 1.10.15: كود المالك — hidetag عبر generateWAMessageFromContent + relayMessage
      // واقتباس DAZAI VERIFIED.
      // 1.10.16: المعرّفات عبر groupMentionTargets (تحويل @lid إلى رقم الهاتف عبر Baileys)
      // حتى يصل المنشن المخفي لأعضاء @lid ويترجمه واتساب باسمهم.
      const participants = (await groupMentionTargets(ctx.metadata, ctx.sock)).map((m) => m.jid);
      if (!participants.length) return ctx.reply('ما لقيت أعضاء المجموعة.');
      const hiddenText = (ctx.rest || '').trim();
      const quotedSource = ctx.quotedRaw || ctx.quoted || null;

      if (quotedSource) {
        try {
          const opened = await openQuotedWithBaileys({
            quotedRaw: quotedSource,
            jid: ctx.jid,
            stanzaId: ctx.quotedId,
            participant: ctx.quotedParticipant,
            updateMedia:
              typeof ctx.sock?.updateMediaMessage === 'function'
                ? ctx.sock.updateMediaMessage.bind(ctx.sock)
                : null,
            downloadMedia:
              typeof ctx.runtime?.viewOnceVault?.downloadMedia === 'function'
                ? ctx.runtime.viewOnceVault.downloadMedia
                : downloadMediaMessage,
            logger: ctx.logger
          });
          if (opened?.buffer && (opened.kind === 'image' || opened.kind === 'video')) {
            const caption = hiddenText || opened.caption || '📢 نداء لجميع أعضاء المجموعة';
            const mediaKey = opened.kind === 'image' ? 'image' : 'video';
            const mimetype = opened.mimetype || (opened.kind === 'image' ? 'image/jpeg' : 'video/mp4');
            await ctx.outbound.send(
              ctx.jid,
              { [mediaKey]: opened.buffer, caption, mimetype },
              { quoted: ctx.msg, mentions: participants }
            );
            return null;
          }
        } catch (err) {
          ctx.logger?.debug?.({ err: err?.message }, 'تعذّر تنزيل وسائط الاقتباس للمخفي');
        }
      }

      const quotedText =
        typeof ctx.quoted === 'object' && ctx.quoted
          ? ctx.quoted.conversation ||
            ctx.quoted.extendedTextMessage?.text ||
            ctx.quoted.imageMessage?.caption ||
            ctx.quoted.videoMessage?.caption ||
            ''
          : '';
      const note = hiddenText || String(quotedText || '').trim() || '📢 نداء لجميع أعضاء المجموعة';
      const botJid = ctx.botJid || ctx.sock?.user?.id || '0@s.whatsapp.net';
      const content = buildHidetagMessage(note, participants, Date.now(), botJid);
      const relay = ctx.sock?.relayMessage;
      if (typeof relay === 'function') {
        try {
          const built =
            typeof generateWAMessageFromContent === 'function'
              ? generateWAMessageFromContent(ctx.jid, content, { userJid: ctx.botJid || ctx.sock?.user?.id })
              : { message: content, key: { id: `DAZAI-HIDE-${Date.now()}` } };
          await relay(ctx.jid, built.message, { messageId: built.key?.id });
          return null;
        } catch (err) {
          ctx.logger?.warn?.({ err: err?.message }, 'تعذّر إرسال المنشن المخفي عبر relayMessage، نرجع لرسالة عادية');
        }
      }
      // احتياطي إن لم يتوفر relayMessage أو فشل: رسالة عادية مع mentions مخفية
      // (نفس أسلوب LoliBot-MD: sendMessage مع contextInfo/mentions)
      return ctx.reply(note, { mentions: participants });
    }
};
