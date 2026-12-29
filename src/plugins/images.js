/**
 * ملف: src/plugins/images.js
 * الوظيفة: أوامر 1.9.0 للصور ورسائل «العرض مرة واحدة»:
 *         - «.شوف» (أو .افتح/.اظهار): ترد على صورة/فيديو «عرض مرة واحدة»
 *           فيحفظها البوت من الرسالة ويرسلها كصورة/فيديو عادي يبقى في المحادثة.
 *         - «.احفظ <اسم>»: حفظ صورة/فيديو (عرض مرة واحدة أو عادي) للأبد بالاسم (للمالك).
 *         - «.صورة <اسم>» (أو .عرض <اسم>): إرسال صورة محفوظة بالاسم.
 *         - «.صوري»: قائمة الصور المحفوظة.
 *         - «.حذف_صورة <اسم>»: حذف صورة محفوظة (للمالك).
 *
 * الملاحظة: الحفظ التلقائي لصور «العرض مرة واحدة» إعداد للمالك في «.اعدادات».
 * إضافة 1.10.3: يستخدم النسخة الملتقطة عند وصول الرسالة إن وُجدت، ورسائل خطأ
 *               توضّح سبب تعذّر التنزيل (مفتاح وسائط فارغ، فشل تنزيل، فشل إعادة رفع…).
 * إضافة 1.10.6: `.شوف` يرد دايمًا — أي فشل (تنزيل، استثناء، مهلة) يرجع برسالة نصية للمستخدم
 *               وتشخيص للمالك؛ أُزيل احتياط forward الصامت الذي كان يتخلي الأمر بلا أي رد.
 * إضافة 1.10.4: التنزيل أساسه المحتوى الداخلي عبر downloadContentFromMessage
 *               (quoted.viewOnce ? quoted : quoted.mediaMessage?.imageMessage|videoMessage|audioMessage)،
 *               والإرسال بلا اقتباس، وعند فشل كل المسارات يرسل للمالك نص التشخيص الكامل.
 * إضافة 1.10.14: `.شوف` أساسه كود المالك الجاهز: فكّ أغلفة الاقتباس (ephemeralMessage/
 *               viewOnceMessage/V2/V2Extension) ثم downloadMediaMessage على الرسالة
 *               المقشّرة بمفتاح الاقتباس {remoteJid, id, participant} مع reuploadRequest،
 *               وإرسال صورة/فيديو/صوت لنفس المحادثة؛ النسخة الملتقطة (ViewOnceVault) تبقى احتياطًا.
 */

import { DIVIDER, kv } from '../lib/frames.js';
import { formatNumber, normalizeArabic, truncate } from '../lib/text.js';
import { mediaTypeOf, isViewOnceWrapper, mediaCaption, resolveInnerMedia, describeMediaKeys } from '../lib/viewonce.js';
import { shortStack } from '../lib/media-download.js';
import { downloadMediaMessage, normalizeMessageContent } from '../lib/baileys.js';
import { runRandomImage } from './dazai-api.js';

/** هل يسمح المالك لغير المالك بعرض الصور المحفوظة؟ (الافتراضي: نعم) */
export function canViewSavedImages(ctx) {
  if (ctx.isOwner) return true;
  const opt = ctx.access?.get?.();
  return !opt?.imagesOwnerOnly;
}

function kindLabel(kind) {
  switch (kind) {
    case 'image':
      return 'صورة';
    case 'video':
      return 'فيديو';
    case 'audio':
      return 'صوت';
    case 'sticker':
      return 'ملصق';
    case 'document':
      return 'مستند';
    default:
      return 'وسائط';
  }
}

function defaultMime(kind) {
  if (kind === 'video') return 'video/mp4';
  if (kind === 'audio') return 'audio/ogg';
  if (kind === 'sticker') return 'image/webp';
  return 'image/jpeg';
}

/** وصف عربي مختصر لسبب فشل التنزيل (يُطبع مع الرسالة ويساعد على تشخيص الحالة) */
const DOWNLOAD_REASON_AR = Object.freeze({
  empty_media_key: 'مفتاح الوسائط فارغ في الرسالة المردود عليها',
  missing_media_key: 'ما فيه مفتاح وسائط في الرسالة المردود عليها',
  no_locator: 'ما فيه رابط للوسائط',
  no_media: 'الرسالة ما فيها وسائط',
  invalid_target: 'تعذّر تحديد الرسالة الأصلية',
  download_failed: 'فشل التنزيل',
  content_failed: 'فشل تنزيل المحتوى الداخلي للوسائط',
  exception: 'خطأ غير متوقع أثناء التنزيل',
  retry_failed: 'فشل طلب إعادة الرفع من المرسل',
  retry_download_failed: 'إعادة الرفع نجحت لكن التنزيل فشل',
  timeout: 'انتهت مهلة التنزيل'
});

/** نص خطأ واضح لفشل تنزيل وسائط «العرض مرة واحدة» (منتهية أو سبق فتحها) */
export function mediaDownloadErrorText(media, fallback = 'تعذّر تنزيل الوسائط — جرّب ترد عليها ثاني.') {
  if (media?.tooBig) return 'حجم الملف كبير، ما أقدر أنزّله.';
  if (media?.error === 'expired' || media?.error === 'failed') {
    const base = 'الوسائط انتهت صلاحيتها أو ما نزلت — رد على الرسالة بسرعة قبل ما تنفتح.';
    const label = DOWNLOAD_REASON_AR[media?.reason];
    return label ? `${base} (${label})` : base;
  }
  return fallback;
}

/** ينزّل وسائط الرسالة المردود عليها: خدمة العرض مرة واحدة إن وُجدت، وإلا سياق المعالج */
async function downloadReplyMedia(ctx) {
  const vault = ctx.runtime?.viewOnceVault;
  if (vault && typeof vault.downloadForReply === 'function') {
    return vault.downloadForReply(ctx);
  }
  return ctx.downloadMedia('quoted');
}

/**
 * 1.10.4: نص تشخيص كامل للمالك عند فشل `.شوف` (error.message + stack مختصر +
 * reason/details + مفاتيح الرسالة: mediaKey وطوله، نوع الرسالة، mimetype،
 * fileEncSha256، directPath) حتى يرسله المالك للمطور ويُصلح بسرعة.
 */
/** 1.11.3: حالة مخزن الالتقاط للتشخيص (null لو ما فيه مخزن) */
export function vaultStateOf(ctx) {
  const vault = ctx?.runtime?.viewOnceVault;
  if (!vault || typeof vault.describeState !== 'function') return null;
  try {
    return vault.describeState(ctx?.quotedId || null);
  } catch {
    return null;
  }
}

/** 1.11.3: وقت قصير آمن للعرض في التشخيص (UTC) */
export function shortClock(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return 'غير معروف';
  try {
    return `${new Date(n).toISOString().slice(11, 16)} UTC`;
  } catch {
    return 'غير معروف';
  }
}

export function buildViewOnceDiagnostics(ctx, media = {}, extra = {}) {
  const source = ctx?.quotedRaw || ctx?.quoted || null;
  const keys = describeMediaKeys(source);
  const lines = [];
  lines.push('— تشخيص للمالك —');
  if (media?.error) lines.push(`error: ${media.error}`);
  if (media?.reason) lines.push(`reason: ${media.reason}`);
  if (media?.source) lines.push(`source: ${media.source}`);
  if (Number.isFinite(media?.details?.length) && media.details.length) {
    lines.push(`details: ${media.details.join(' ; ')}`);
  }
  if (extra?.forwardError) lines.push(`forward: ${extra.forwardError}`);
  lines.push(
    `keys: mediaKey=${keys.hasMediaKey ? `نعم (${keys.mediaKeyLength} bytes)` : 'لا'} · type=${keys.messageType || 'غير معروف'} · mimetype=${keys.mimetype || 'غير معروف'} · viewOnce=${keys.viewOnce}`
  );
  lines.push(
    `fields: outer=${(keys.outerKeys || []).join(',') || 'لا شيء'} · fileEncSha256=${keys.hasFileEncSha256 ? `نعم (${keys.fileEncSha256Length})` : 'لا'} · directPath=${keys.hasDirectPath ? `نعم (${keys.directPathLength})` : 'لا'} · url=${keys.hasUrl ? keys.urlHost || 'نعم' : 'لا'}`
  );
  if (extra?.captured === false) lines.push('captured: لا توجد نسخة ملتقطة');
  // 1.11.6: تفاصيل استعادة رسائل fromMe (مرسلة من رقم المالك) التي تصل من واتساب فاضية
  if (extra?.fromMeEmpty) {
    lines.push('fromMe: نعم (الرسالة من رقم المالك) — واتساب يعطي الأجهزة المرتبطة نسخة بلا ملف الوسائط.');
  }
  if (extra?.recovery) {
    const rec = extra.recovery;
    lines.push(
      `recovery: ${(rec.attempts || []).join(', ') || 'لا محاولات'}${rec.requestId ? ` · request=${rec.requestId}` : ''}`
    );
  }
  // 1.11.3: حجم المخزن + آخر 5 مفاتيح + هل onUpsert شاف الـ stanzaId المردود عليه
  const state = extra?.vaultState || vaultStateOf(ctx);
  if (state) {
    lines.push(
      `vault: size=${state.size} (viewonce=${state.viewOnceSize} · media=${state.mediaSize}) · started=${shortClock(state.startedAt)} · version=${ctx?.cfg?.version || 'غير معروف'}`
    );
    lines.push(`vault keys (آخر 5): ${state.keys?.length ? state.keys.join(', ') : 'فارغ'}`);
    if (ctx?.quotedId) {
      const seen = state.seen;
      lines.push(
        seen
          ? `quoted ${ctx.quotedId}: onUpsert شافها (status=${seen.status}${seen.reason ? `, reason=${seen.reason}` : ''}${seen.kind ? `, kind=${seen.kind}` : ''})`
          : `quoted ${ctx.quotedId}: onUpsert ما شافها`
      );
      // 1.11.5: شكل الرسالة الخام ونوع الـ upsert للتشخيص
      if (seen && (seen.shape || seen.type)) {
        lines.push(`raw: type=${seen.type || 'غير معروف'} · shape=${seen.shape || 'none'}`);
      }
    }
  }
  return lines.join('\n');
}

/** 1.10.6: نص الخطأ المختصر لاستثناء غير متوقع داخل الأمر */
/** 1.10.9: تنبيه المالك لو الرسالة وصلت قبل التحديث وما انلتقطت وقتها */
export const NOT_CAPTURED_NOTE = 'ما التقطتها وقت وصولها؛ من الحين ألتقطها';

export function notCapturedNote(captured, quotedSource, state = null) {
  if (captured?.buffer) return '';
  const seen = state?.seen || null;
  if (seen) {
    if (seen.status === 'failed') {
      return `الالتقاط شاف الرسالة وقت وصولها لكن ما قدر ينزّل الوسائط (${seen.reason || 'سبب غير معروف'}) — أرسلها مرة ثانية وجرّب .شوف.`;
    }
    if (seen.status === 'no_media') {
      return 'الالتقاط شاف الرسالة وقت وصولها لكن ما فيها وسائط تُلتقط — تأكد إنك ترد على صورة/فيديو «العرض مرة واحدة» أو صورة عادية.';
    }
    return `الالتقاط شاف الرسالة وقت وصولها (${seen.status}) لكن ما فيها نسخة محفوظة — أرسلها مرة ثانية وجرّب .شوف.`;
  }
  if (state) {
    const fresh = Number(state.startedAt) > 0 && Date.now() - Number(state.startedAt) < 20 * 60 * 1000;
    if (fresh) {
      return `${NOT_CAPTURED_NOTE} — غالبًا الصورة وصلت قبل تشغيل النسخة الجديدة (الالتقاط بدأ ${shortClock(state.startedAt)}). أرسل صورة جديدة وجرّب .شوف.`;
    }
    return `${NOT_CAPTURED_NOTE} — الالتقاط ما لقطها: الرسالة ما مرّت على البوت بعد تشغيل النسخة الجديدة (يمكن وصلت والبوت كان مفصولًا). أرسل صورة جديدة وجرّب .شوف.`;
  }
  return isViewOnceWrapper(quotedSource) ? NOT_CAPTURED_NOTE : '';
}

export function thrownDiagnostics(err) {
  const lines = ['— تشخيص للمالك —', 'error: exception'];
  lines.push(`exception: ${String(err?.name || 'Error')}: ${String(err?.message || err)}`);
  const stack = shortStack(err);
  if (stack) lines.push(`stack: ${stack}`);
  return lines.join('\n');
}

/** يرسل وسائط محفوظة كنوعها العادي (صورة/فيديو/صوت/ملصق) */
async function sendStoredMedia(ctx, media, caption = '') {
  const mimetype = String(media.mimetype || '').toLowerCase();
  if (mimetype.startsWith('video/')) return ctx.sendVideo(media.buffer, caption, mimetype);
  if (mimetype.startsWith('audio/')) return ctx.sendAudio(media.buffer, mimetype);
  if (mimetype === 'image/webp' && ctx.sendSticker) return ctx.sendSticker(media.buffer);
  return ctx.sendImage(media.buffer, caption, mimetype || 'image/jpeg');
}

// 1.10.14: أدوات فتح «عرض مرة واحدة» بكود المالك (downloadMediaMessage على الرسالة المقشّرة).
// لوجر آمن: Baileys ينادي ctx.logger.info عند طلب إعادة الرفع (410/404) فلا نمرّر undefined.
const SAFE_LOGGER = Object.freeze({
  info() {},
  warn() {},
  error() {},
  debug() {},
  trace() {},
  fatal() {},
  child() {
    return SAFE_LOGGER;
  }
});

/** فكّ أغلفة الاقتباس بنفس طريقة الكود المرسل: normalizeMessageContent + حلقة الأغلفة */
export function unwrapQuotedForOpen(quotedRaw) {
  const normalize = typeof normalizeMessageContent === 'function' ? normalizeMessageContent : null;
  let q = normalize ? normalize(quotedRaw) || quotedRaw : quotedRaw;
  for (let d = 0; d < 5 && q; d += 1) {
    const nxt =
      q.ephemeralMessage?.message ||
      q.viewOnceMessage?.message ||
      q.viewOnceMessageV2?.message ||
      q.viewOnceMessageV2Extension?.message;
    if (!nxt) break;
    q = (normalize ? normalize(nxt) : null) || nxt;
  }
  return q || null;
}

/** نوع الوسائط داخل اقتباس «عرض مرة واحدة» بعد فكّ الأغلفة: image | video | audio | null */
export function openedMediaOf(quotedRaw) {
  const q = unwrapQuotedForOpen(quotedRaw);
  if (!q) return { q: null, kind: null, media: null };
  if (q.imageMessage) return { q, kind: 'image', media: q.imageMessage };
  if (q.videoMessage) return { q, kind: 'video', media: q.videoMessage };
  if (q.audioMessage) return { q, kind: 'audio', media: q.audioMessage };
  return { q, kind: null, media: null };
}

/**
 * 1.10.14: ينزّل وسائط «عرض مرة واحدة» بكود المالك تمامًا:
 * downloadMediaMessage({ key: { remoteJid, id, participant }, message: q }, 'buffer', {}, { logger, reuploadRequest })
 * @returns {Promise<{ buffer: Buffer, kind: string, media: object, q: object, mimetype: string, caption: string, ptt: boolean } | { buffer: null, kind: null, media: null }>}
 */
export async function openQuotedWithBaileys({
  quotedRaw,
  jid,
  stanzaId,
  participant,
  updateMedia = null,
  logger = null,
  downloadMedia = downloadMediaMessage
} = {}) {
  const { q, kind, media } = openedMediaOf(quotedRaw);
  if (!kind || !media) return { buffer: null, kind: null, media: null };
  if (typeof downloadMedia !== 'function') throw new Error('downloadMediaMessage unavailable');
  const key = { remoteJid: jid, id: stanzaId, participant };
  const ctxOpts = { logger: logger && typeof logger.info === 'function' ? logger : SAFE_LOGGER };
  if (typeof updateMedia === 'function') ctxOpts.reuploadRequest = updateMedia;
  const buffer = await downloadMedia({ key, message: q }, 'buffer', {}, ctxOpts);
  if (!buffer || !buffer.length) throw new Error('empty_media_buffer');
  return {
    buffer,
    kind,
    media,
    q,
    mimetype: String(media.mimetype || '').toLowerCase(),
    caption: typeof media.caption === 'string' ? media.caption.trim() : '',
    ptt: Boolean(media.ptt)
  };
}

export const imageCommands = [
  {
    id: 'see',
    name: 'شوف',
    aliases: ['افتح', 'اظهار', 'إظهار', 'عرض_مره_واحده', 'فتح_العرض', 'viewonce'],
    category: 'stickers',
    description: 'يفتح صورة/فيديو/صوت «العرض مرة واحدة» المردود عليها ويرسلها عادية',
    usage: '.شوف (رد على رسالة عرض مرة واحدة)',
    async run(ctx) {
      try {
        const vault = ctx.runtime?.viewOnceVault;
        const captured = ctx.getCapturedViewOnce?.(ctx.quotedId) || vault?.getCaptured?.(ctx.quotedId) || null;
        const quotedSource = ctx.quotedRaw || ctx.quoted || null;
        // 1.10.4: المحتوى الداخلي بأسلوب كود الإضافة الجاهز
        // (quoted.viewOnce ? quoted : quoted.mediaMessage?.imageMessage|videoMessage|audioMessage)
        const inner = resolveInnerMedia(quotedSource);
        if (!quotedSource && !captured) {
          return ctx.reply('ردّ على صورة أو فيديو «العرض مرة واحدة» واكتب: .شوف');
        }
        // 1.10.14: الأساس — كود المالك: فكّ الأغلفة ثم downloadMediaMessage بمفتاح الاقتباس
        let direct = null;
        if (quotedSource) {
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
              // نفس downloadMediaMessage التي تحملها الخزنة (full بايلز)؛ تبقى قابلة للاختبار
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
        let kind = direct?.kind || captured?.kind || inner?.kind || null;
        if (!kind && quotedKind && quotedKind !== 'document' && quotedKind !== 'sticker') kind = quotedKind;
        if (!kind || kind === 'document' || kind === 'sticker') {
          const baseText = isViewOnceWrapper(quotedSource)
            ? 'الوسائط انتهت صلاحيتها أو ما نزلت — رد على الرسالة بسرعة قبل ما تنفتح.'
            : 'الرسالة المردود عليها ما فيها صورة أو فيديو أقدر أعرضه.';
          if (!ctx.isOwner) return ctx.reply(baseText);
          const state = vaultStateOf(ctx);
          const diag = buildViewOnceDiagnostics(ctx, { error: 'no_media', reason: isViewOnceWrapper(quotedSource) ? 'no_inner_media' : 'not_media' }, { captured: Boolean(captured), vaultState: state });
          const note = notCapturedNote(captured, quotedSource, state);
          return ctx.reply(`${baseText}\n\n${diag}${note ? `\n${note}` : ''}`);
        }
        // 1.10.14: الالتقاط (ViewOnceVault) احتياطًا إذا فشل التنزيل المباشر
        let buffer = direct?.buffer || captured?.buffer || null;
        let mimetype = String(direct?.mimetype || captured?.mimetype || inner?.mimetype || '').toLowerCase();
        let caption = String(direct?.caption || captured?.caption || inner?.caption || '').trim();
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
            const baseText = mediaDownloadErrorText(media, 'تعذّر تنزيل الوسائط — الوسائط انتهت صلاحيتها أو ما نزلت، رد على الرسالة بسرعة.');
            if (!ctx.isOwner) return ctx.reply(baseText);
            const state = vaultStateOf(ctx);
            const diag = buildViewOnceDiagnostics(ctx, media, { captured: Boolean(captured), vaultState: state });
            const note = notCapturedNote(captured, quotedSource, state);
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
        if (!caption) caption = mediaCaption(ctx.quoted);
        // الإرسال بلا اقتباس (اختياري) — أنظف وأأمن من الاعتماد على رسالة مردود عليها انتهت صلاحيتها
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
  },
  {
    id: 'saveImage',
    name: 'احفظ',
    aliases: ['حفظ_صوره', 'حفظ صوره', 'احفظ_صوره', 'save_image'],
    category: 'stickers',
    ownerOnly: true,
    description: 'حفظ صورة/فيديو (أو عرض مرة واحدة) للأبد بالاسم (للمالك)',
    usage: '.احفظ اسم (رد على الصورة أو الفيديو)',
    async run(ctx) {
      if (!ctx.images) return ctx.reply('مخزن الصور غير متاح.');
      const name = String(ctx.rest || '').trim();
      if (!name) return ctx.reply('اكتب اسمًا للصورة بعد الأمر: .احفظ اسم (رد على الصورة)');
      if (!ctx.quoted) return ctx.reply('ردّ على الصورة أو الفيديو واكتب: .احفظ <الاسم>');
      const vault = ctx.runtime?.viewOnceVault;
      const captured = ctx.getCapturedViewOnce?.(ctx.quotedId) || vault?.getCaptured?.(ctx.quotedId) || null;
      const quotedKind = mediaTypeOf(ctx.quoted);
      let kind = quotedKind || captured?.kind || null;
      if (!kind || kind === 'document') {
        return ctx.reply('الرسالة المردود عليها ما فيها صورة أو فيديو أقدر أحفظه.');
      }
      let buffer = captured?.buffer || null;
      let mimetype = String(captured?.mimetype || '').toLowerCase();
      if (!buffer) {
        const media = await downloadReplyMedia(ctx);
        if (!media?.buffer) {
          return ctx.reply(
            mediaDownloadErrorText(media, 'تعذّر تنزيل الصورة — الوسائط انتهت صلاحيتها أو ما نزلت، رد على الرسالة بسرعة.')
          );
        }
        buffer = media.buffer;
        if (media.kind && media.kind !== 'document') kind = media.kind;
        if (!mimetype) mimetype = String(media.mimetype || '').toLowerCase();
      }
      const raw = ctx.quoted?.[`${kind}Message`] || {};
      if (!mimetype) mimetype = String(raw.mimetype || defaultMime(kind)).toLowerCase();
      const saved = ctx.images.save(name, buffer, { mimetype, savedBy: ctx.sender });
      if (!saved.ok) return ctx.reply(`تعذّر الحفظ: ${saved.error}`);
      return ctx.panel('✅ تم حفظ الصورة', [
        kv('الاسم', name),
        kv('النوع', kindLabel(kind)),
        kv('الحجم', `${Math.round(buffer.length / 1024)} كيلوبايت`),
        DIVIDER,
        `لإرسالها: .صورة ${name}`
      ], {
        buttons: [
          { id: 'cmd:images', text: '📋 صوري' },
          { id: 'cmd:menu', text: '📋 الأوامر' }
        ]
      });
    }
  },
  {
    id: 'image',
    name: 'صوره',
    aliases: ['صورة', 'عرض', 'عرض_صوره', 'اعرض', 'image', 'send_image'],
    category: 'stickers',
    description: 'إرسال صورة محفوظة بالاسم، أو صورة عشوائية بلا اسم',
    usage: '.صورة اسم | .عرض اسم | .صورة',
    async run(ctx) {
      if (!canViewSavedImages(ctx)) {
        return ctx.reply('عرض الصور المحفوظة للمالك فقط حاليًا.');
      }
      const name = String(ctx.rest || '').trim();
      // 1.10.7: «.صورة» بلا اسم تجيب صورة عشوائية من Dazai API
      if (!name) {
        return runRandomImage(ctx);
      }
      if (!ctx.images) return ctx.reply('مخزن الصور غير متاح.');
      const found = ctx.images.get(name);
      if (!found) {
        return ctx.reply(`ما لقيت صورة باسم «${name}». اكتب .صوري لعرض الأسماء المحفوظة.`);
      }
      await sendStoredMedia(ctx, found);
      return null;
    }
  },
  {
    id: 'images',
    name: 'صوري',
    aliases: ['صور', 'الصور', 'صور_محفوظه', 'صوري_المحفوظه', 'images'],
    category: 'stickers',
    description: 'قائمة الصور والفيديوهات المحفوظة',
    usage: '.صوري',
    async run(ctx) {
      if (!canViewSavedImages(ctx)) {
        return ctx.reply('عرض الصور المحفوظة للمالك فقط حاليًا.');
      }
      const list = ctx.images ? ctx.images.list() : [];
      if (!list.length) {
        return ctx.panel('🖼️ الصور المحفوظة', [
          'ما فيه صور محفوظة بعد.',
          'ردّ على صورة واكتب: .احفظ اسم',
          'أو ردّ على «عرض مرة واحدة» بـ .شوف ثم .احفظ اسم'
        ]);
      }
      const lines = [`العدد: ${formatNumber(list.length)}`];
      for (const img of list.slice(0, 40)) {
        const tag = img.auto ? ' (تلقائي)' : '';
        lines.push(`✦ ${img.name}${tag} — ${Math.round((img.size || 0) / 1024)} كيلوبايت`);
      }
      if (list.length > 40) lines.push(`… و${formatNumber(list.length - 40)} أخرى`);
      lines.push(DIVIDER);
      lines.push('لإرسال أي صورة: .صورة الاسم');
      return ctx.panel('🖼️ الصور المحفوظة', lines, {
        buttons: [{ id: 'cmd:menu', text: '📋 الأوامر' }]
      });
    }
  },
  {
    id: 'deleteImage',
    name: 'حذف_صوره',
    aliases: ['حذف صوره', 'حذف_صورة', 'امسح_صوره', 'delete_image'],
    category: 'stickers',
    ownerOnly: true,
    description: 'حذف صورة محفوظة بالاسم (للمالك)',
    usage: '.حذف_صورة اسم',
    async run(ctx) {
      const name = String(ctx.rest || '').trim();
      if (!name) return ctx.reply('اكتب اسم الصورة: .حذف_صورة اسم');
      if (!ctx.images) return ctx.reply('مخزن الصور غير متاح.');
      const removed = ctx.images.remove(name);
      return ctx.panel('🗑️ حذف صورة', [
        removed ? `حُذفت «${name}»` : `ما لقيت صورة باسم «${name}»`
      ]);
    }
  }
];
