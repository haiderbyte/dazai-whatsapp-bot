/**
 * ملف: src/plugins/see.js
 * الوظيفة: أمر «.شوف» — فتح «العرض مرة واحدة».
 *
 * 1.10.26 (طلب المالك): صار المسار الأساسي هو نسخة YukiBot-MD حرفيًا
 * (https://github.com/iamDestroy/YukiBot-MD/blob/main/cmds/utils/read.js):
 *   extractMessageContent ← downloadContentFromMessage → تجميع البث → إرسال.
 * وإذا فشل هذا المسار (وسائط منتهية، جلسة بلا مفتاح، إلخ) تُستعمل مسارات 1.10.4–1.10.15
 * الاحتياطية كما هي حتى لا يتعطل الأمر أبدًا.
 */
import { mediaTypeOf, isViewOnceWrapper, mediaCaption, resolveInnerMedia, hasEmptyMedia } from '../lib/viewonce.js';
import { shortStack, downloadInnerContent } from '../lib/media-download.js';
import { baileysExport, downloadMediaMessage, downloadContentFromMessage } from '../lib/baileys.js';
import {
  buildViewOnceDiagnostics,
  notCapturedNote,
  thrownDiagnostics,
  mediaDownloadErrorText,
  openQuotedWithBaileys,
  vaultStateOf
} from './images.js';

/** 1.11.6: نص فشل .شوف على وسائط مرسلة من رقم المالك نفسه وصلت من واتساب فاضية */
export const FROM_ME_EMPTY_TEXT =
  'الوسائط مرسلة من رقمك نفسه، وواتساب يعطي الأجهزة المرتبطة نسخة فاضية منها (بلا ملف) — ما أقدر أنزّلها. جرّب ترسل «عرض مرة واحدة» من رقم ثاني، أو أرسلها عادية.';

/** 1.10.15: تعليق كشف الوسائط المخفية */
export function revealCaption(kind) {
  if (kind === 'video') return 'تم كشف الفيديو المخفي';
  if (kind === 'audio') return 'تم كشف الصوت المخفي';
  return 'تم كشف الصورة المخفي';
}

/**
 * 1.10.26: نسخة YukiBot-MD كما هي (cmds/utils/read.js)
 * ترجع true لو أرسلت الوسائط، وfalse لو ما نفعت حتى نكمل بالاحتياط.
 */
async function yukiReadViewOnce(ctx, quotedSource) {
  if (!quotedSource || typeof ctx.sendImage !== 'function') return false;
  const extractMessageContent = baileysExport('extractMessageContent');
  const rawContent = quotedSource?.message || quotedSource;
  const content = typeof extractMessageContent === 'function' ? extractMessageContent(rawContent) : rawContent;
  if (!content) return false;
  const messageType = Object.keys(content).find((k) => /Message$/.test(k)) || Object.keys(content)[0];
  const mediaMessage = content[messageType];
  if (!mediaMessage || !/Message$/.test(String(messageType))) return false;
  const kind = String(messageType).replace('Message', '').toLowerCase();
  if (!['image', 'video', 'audio'].includes(kind)) return false;
  if (typeof downloadContentFromMessage !== 'function') return false;
  const stream = await downloadContentFromMessage(mediaMessage, kind, {});
  if (!stream) return false;
  let buffer = Buffer.from([]);
  const maxBytes = ctx.cfg?.limits?.maxMediaBytes ?? Infinity;
  for await (const chunk of stream) {
    buffer = Buffer.concat([buffer, chunk]);
    if (buffer.length > maxBytes) break;
  }
  if (!buffer.length) return false;
  const caption = mediaMessage.caption || '';
  if (kind === 'video') await ctx.sendVideo(buffer, caption, mediaMessage.mimetype || 'video/mp4');
  else if (kind === 'audio') await ctx.sendAudio(buffer, mediaMessage.mimetype || 'audio/ogg; codecs=opus', { ptt: mediaMessage.ptt || false });
  else await ctx.sendImage(buffer, caption, mediaMessage.mimetype || 'image/jpeg');
  return true;
}

async function downloadReplyMedia(ctx) {
  const vault = ctx.runtime?.viewOnceVault;
  if (vault && typeof vault.downloadForReply === 'function') {
    return vault.downloadForReply(ctx);
  }
  return ctx.downloadMedia('quoted');
}

function defaultMime(kind) {
  if (kind === 'video') return 'video/mp4';
  if (kind === 'audio') return 'audio/ogg';
  if (kind === 'sticker') return 'image/webp';
  return 'image/jpeg';
}

/** نوع الوسائط المرسل مع الأمر نفسه (صورة/فيديو/صوت بلا اقتباس) */
function ownMediaKind(ctx) {
  const m = ctx.msg?.message || null;
  if (!m) return null;
  if (m.imageMessage) return 'image';
  if (m.videoMessage) return 'video';
  if (m.audioMessage) return 'audio';
  return null;
}

/**
 * 1.11.6: هل الرسالة المردود عليها من رقم المالك نفسه وجاءت من واتساب بلا ملف وسائط؟
 * نفرّق بين «وصلت فاضية» (recovering/no_media أو الأصل بلا مفتاح/رابط) وبين وسائط
 * حقيقية فشل تنزيلها لسبب آخر (منتهية/شبكة) — الثانية تبقى رسالتها العامة.
 */
function isFromMeEmptyQuoted(vault, ctx, quotedSource, seenInfo) {
  const fromMe = Boolean(ctx?.quotedFromMe || seenInfo?.fromMe);
  if (!fromMe) return false;
  if (seenInfo?.status === 'recovering' || seenInfo?.status === 'no_media') return true;
  const original = vault?.getOriginal?.(ctx?.jid, ctx?.quotedId) || null;
  const source = original?.message || original || quotedSource || null;
  return source ? hasEmptyMedia(source) : false;
}

export const seeCommand = {
    id: 'see',
    name: 'شوف',
    aliases: ['افتح', 'اظهار', 'إظهار', 'كشف', 'كشف_المخفي', 'عرض_مره_واحده', 'فتح_العرض', 'viewonce'],
    category: 'stickers',
    description: 'يفتح صورة/فيديو/صوت «العرض مرة واحدة» المردود عليها ويرسلها عادية',
    usage: '.شوف (رد على رسالة عرض مرة واحدة)',
    async run(ctx) {
      try {
        const vault = ctx.runtime?.viewOnceVault;
        let captured = ctx.getCapturedViewOnce?.(ctx.quotedId) || vault?.getCaptured?.(ctx.quotedId) || null;
        const quotedSource = ctx.quotedRaw || ctx.quoted || null;
        const seenInfo = vault?.seenInfo?.(ctx.quotedId) || null;
        const fromMeQuoted = Boolean(ctx.quotedFromMe || seenInfo?.fromMe);
        let recovery = null;
        // 1.11.6: رسالة من رقم المالك نفسه (fromMe) — واتساب يعطي الأجهزة المرتبطة نسخة فاضية
        // من «عرض مرة واحدة»، فنحاول استعادتها من الهاتف قبل ما نستسلم.
        if (!captured?.buffer && fromMeQuoted && ctx.quotedId && typeof vault?.recoverFromMe === 'function') {
          try {
            const rec = await vault.recoverFromMe({ jid: ctx.jid, id: ctx.quotedId });
            if (rec?.buffer) captured = rec;
          } catch (err) {
            ctx.logger?.debug?.({ err: err?.message, quotedId: ctx.quotedId }, 'فشل استعادة وسائط fromMe');
          }
          recovery = vault?.recoveryOf?.(ctx.quotedId) || null;
        }
        if (!quotedSource && !captured) {
          return ctx.reply('ردّ على صورة أو فيديو «العرض مرة واحدة» واكتب: .شوف');
        }
        // 1.11.1: لو الوسائط ملتقطة لحظة وصولها أرسلها فورًا بلا أي محاولة تنزيل
        // (الاقتباس من واتساب قد يأتي بلا mediaKey/url/مفاتيح أصلًا).
        if (captured?.buffer && captured.kind && captured.kind !== 'sticker' && captured.kind !== 'document') {
          const capKind = captured.kind;
          const capMime = String(captured.mimetype || '').toLowerCase() || defaultMime(capKind);
          const capText = String(captured.caption || '').trim() || mediaCaption(ctx.quoted) || revealCaption(capKind);
          const capOpts = { quoted: null };
          if (capKind === 'video') await ctx.sendVideo(captured.buffer, capText, capMime, capOpts);
          else if (capKind === 'audio') await ctx.sendAudio(captured.buffer, capMime, capOpts);
          else await ctx.sendImage(captured.buffer, capText, capMime, capOpts);
          return null;
        }
        // 1.10.26: الأساس — نسخة YukiBot-MD (cmds/utils/read.js)
        try {
          if (await yukiReadViewOnce(ctx, quotedSource)) return null;
        } catch (err) {
          ctx.logger?.debug?.(
            { err: err?.message, quotedId: ctx.quotedId },
            'فشل مسار YukiBot-MD لـ«عرض مرة واحدة» — نكمل بالمسارات الاحتياطية'
          );
        }
        // 1.10.4: المحتوى الداخلي بأسلوب كود الإضافة الجاهز
        const inner = resolveInnerMedia(quotedSource);
        // 1.10.15: مسار المالك — downloadContentFromMessage على المحتوى الداخلي
        let content = null;
        if (quotedSource) {
          try {
            const downloadContent =
              typeof vault?.downloadContent === 'function' ? vault.downloadContent.bind(vault) : downloadContentFromMessage;
            if (inner && typeof downloadContent === 'function') {
              const res = await downloadInnerContent({
                inner: inner.inner,
                media: inner.media,
                type: inner.type,
                maxBytes: ctx.cfg?.limits?.maxMediaBytes ?? Infinity,
                timeoutMs: 25000,
                downloadContent: (media, type) => downloadContent(media, type, {}),
                logger: ctx.logger
              });
              if (res?.buffer) {
                content = {
                  buffer: res.buffer,
                  kind: inner.kind,
                  mimetype: inner.mimetype,
                  caption: inner.caption,
                  media: inner.media
                };
              }
            }
          } catch (err) {
            ctx.logger?.debug?.(
              { err: err?.message, quotedId: ctx.quotedId },
              'فشل downloadContentFromMessage لـ«عرض مرة واحدة» — نجرب المسارات الأخرى'
            );
          }
        }
        // 1.10.14: مسار downloadMediaMessage (احتياطي)
        let direct = null;
        if (!content && quotedSource) {
          try {
            direct = await openQuotedWithBaileys({
              quotedRaw: quotedSource,
              jid: ctx.jid,
              stanzaId: ctx.quotedId,
              participant: ctx.quotedParticipant,
              updateMedia:
                typeof ctx.sock?.updateMediaMessage === 'function'
                  ? ctx.sock.updateMediaMessage.bind(ctx.sock)
                  : null,
              downloadMedia: typeof vault?.downloadMedia === 'function' ? vault.downloadMedia : downloadMediaMessage,
              logger: ctx.logger
            });
          } catch (err) {
            ctx.logger?.debug?.(
              { err: err?.message, quotedId: ctx.quotedId },
              'فشل downloadMediaMessage المباشر لـ«عرض مرة واحدة» — نجرب الالتقاط'
            );
          }
        }
        const quotedKind = mediaTypeOf(ctx.quoted);
        let kind = content?.kind || direct?.kind || captured?.kind || inner?.kind || null;
        if (!kind && quotedKind && quotedKind !== 'document' && quotedKind !== 'sticker') kind = quotedKind;
        if (!kind) kind = ownMediaKind(ctx);
        if (!kind || kind === 'document' || kind === 'sticker') {
          const fromMeEmpty = isFromMeEmptyQuoted(vault, ctx, quotedSource, seenInfo);
          const baseText = fromMeEmpty
            ? FROM_ME_EMPTY_TEXT
            : isViewOnceWrapper(quotedSource)
              ? 'الوسائط انتهت صلاحيتها أو ما نزلت — رد على الرسالة بسرعة قبل ما تنفتح.'
              : 'الرسالة المردود عليها ما فيها صورة أو فيديو أقدر أعرضه.';
          if (!ctx.isOwner) return ctx.reply(baseText);
          const state = vaultStateOf(ctx);
          const diag = buildViewOnceDiagnostics(
            ctx,
            { error: 'no_media', reason: fromMeEmpty ? 'from_me_empty_media' : isViewOnceWrapper(quotedSource) ? 'no_inner_media' : 'not_media' },
            { captured: Boolean(captured), vaultState: state, recovery, fromMeEmpty }
          );
          const note = fromMeEmpty ? '' : notCapturedNote(captured, quotedSource, state);
          return ctx.reply(`${baseText}\n\n${diag}${note ? `\n${note}` : ''}`);
        }
        // 1.10.15: التجربة الملتقطة (ViewOnceVault) احتياطًا، ثم مسار downloadReplyMedia
        let buffer = content?.buffer || direct?.buffer || captured?.buffer || null;
        let mimetype = String(
          content?.mimetype || direct?.mimetype || captured?.mimetype || inner?.mimetype || ''
        ).toLowerCase();
        let caption = String(content?.caption || direct?.caption || captured?.caption || inner?.caption || '').trim();
        const ptt = Boolean(direct?.ptt || inner?.media?.ptt);
        if (!buffer) {
          let media = null;
          try {
            media = await downloadReplyMedia(ctx);
          } catch (err) {
            media = {
              buffer: null,
              tooBig: false,
              error: 'failed',
              reason: 'exception',
              details: [`exception: ${String(err?.name || 'Error')}: ${String(err?.message || err)} | stack: ${shortStack(err)}`]
            };
          }
          if (!media?.buffer) {
            // 1.10.6: لا نسكت أبدًا — دايمًا نرد بالنص (والتشخيص الكامل للمالك)
            const fromMeEmpty = isFromMeEmptyQuoted(vault, ctx, quotedSource, seenInfo);
            const baseText = fromMeEmpty
              ? FROM_ME_EMPTY_TEXT
              : mediaDownloadErrorText(media, 'تعذّر تنزيل الوسائط — الوسائط انتهت صلاحيتها أو ما نزلت، رد على الرسالة بسرعة.');
            if (!ctx.isOwner) return ctx.reply(baseText);
            const state = vaultStateOf(ctx);
            const diag = buildViewOnceDiagnostics(ctx, media, { captured: Boolean(captured), vaultState: state, recovery, fromMeEmpty });
            const note = fromMeEmpty ? '' : notCapturedNote(captured, quotedSource, state);
            return ctx.reply(`${baseText}\n\n${diag}${note ? `\n${note}` : ''}`);
          }
          buffer = media.buffer;
          if (media.kind && (media.kind === 'image' || media.kind === 'video' || media.kind === 'audio')) kind = media.kind;
          if (!mimetype) mimetype = String(media.mimetype || '').toLowerCase();
          if (!caption) caption = String(media.caption || '').trim();
        }
        if (!mimetype) {
          const raw = inner?.media || ctx.quoted?.[`${kind}Message`] || {};
          mimetype = String(raw.mimetype || defaultMime(kind)).toLowerCase();
        }
        if (!caption) caption = mediaCaption(ctx.quoted) || revealCaption(kind);
        // الإرسال بلا اقتباس — أنظف وأأمن من رسالة مردود عليها انتهت صلاحيتها
        const sendOpts = { quoted: null };
        if (kind === 'video') await ctx.sendVideo(buffer, caption, mimetype, sendOpts);
        else if (kind === 'audio') await ctx.sendAudio(buffer, mimetype, ptt ? { ...sendOpts, ptt: true } : sendOpts);
        else await ctx.sendImage(buffer, caption, mimetype, sendOpts);
        return null;
      } catch (err) {
        ctx.logger?.error?.({ err: err?.message }, 'فشل أمر .شوف');
        const brief = 'تعذّر فتح الوسائط — جرّب ترد عليها ثاني.';
        if (!ctx.isOwner) return ctx.reply(brief);
        return ctx.reply(`${brief}\n\n${thrownDiagnostics(err)}`);
      }
    }
};
