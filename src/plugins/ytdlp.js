/**
 * ملف: src/plugins/ytdlp.js
 * الوظيفة (1.13.4): yt-dlp صار أمرًا واحدًا فقط — «.تحميل <رابط>»:
 *   - يجلب جودات الفيديو من أي موقع يدعمه yt-dlp (يوتيوب، تيك توك، إنستغرام،
 *     فيسبوك، تويتر/X، سناب شات، بينترست...) ويرسلها كأزرار (فيديو بملف واحد
 *     mp4 حتى 720p + صوت m4a)، والاختيار ينزّل الجودة ويرسلها (≤64MB) ثم
 *     ينظّف المؤقت، وإلا يرد برابط بديل.
 *   - 1.13.4: صار يتحقق أن أداة yt-dlp تشتغل فعلًا (--version) ويصلح نفسه
 *     (إعادة تنزيل / نسخة musl / zipapp بايثون) ويعطي يوتيوب JS runtime node.
 *   - 1.13.4: لو فشل yt-dlp في رابط يوتيوب يجرّب بديل youtubei.js (مكتبة npm
 *     خفيفة بلا باينري) قبل الرجوع للمصادر القديمة.
 *   - وللمالك: تظهر رسالة تشخيص قصيرة بخطأ yt-dlp الحقيقي.
 *   - إن فشل كل شي يرجع لنفس أمر «.تحميل» القديم بمصادره (YukiBot-MD ثم nezuko).
 */
import { errFrame } from '../lib/frames.js';
import { truncate } from '../lib/text.js';
import {
  DEFAULT_AUDIO_FORMAT,
  DEFAULT_VIDEO_FORMAT,
  YTDLP_MAX_SEND_BYTES,
  downloadFormat,
  fetchVideoInfo,
  formatBytes,
  formatDuration,
  formatEntryLabel,
  getFormatSelection,
  hasFfmpeg,
  pickFormats,
  probeYtDlpCaps,
  resolveYtDlp,
  storeFormatSelection,
  ytdlpErrorMessage,
  ytdlpExtraArgsFor,
  ytdlpTmpEnv
} from '../lib/ytdlp.js';
import { getYoutubeJsMedia, isYoutubeLink } from '../lib/youtube-js.js';

/** يستخرج أول رابط http(s) من النص (وينظّف علامات الترقيم في آخره) */
export function extractUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s<>"']+/i);
  if (!m) return '';
  return m[0].replace(/[)\]}.,،;؛]+$/g, '');
}

/** هل طلب المستخدم الصوت فقط؟ (.تحميل صوت <رابط>) */
export function wantsAudioOnly(rest) {
  return /(?:^|\s)(صوت|اغنيه|أغنيه|اغنية|أغنية|audio|mp3)(?:\s|$)/i.test(String(rest || ''));
}

/** اعتماديات قابلة للحقن في الاختبارات (ctx.ytdlpDeps) */
function depsOf(ctx) {
  const d = ctx?.ytdlpDeps && typeof ctx.ytdlpDeps === 'object' ? ctx.ytdlpDeps : {};
  return {
    baseDir: ctx?.cfg?.ytdlp?.baseDir || process.cwd(),
    env: ctx?.env || process.env,
    fetchImpl: d.fetchImpl || ctx?.fetchImpl || globalThis.fetch,
    execFileImpl: d.execFileImpl,
    platform: d.platform,
    arch: d.arch,
    tmpRoot: d.tmpRoot,
    loadInnertube: d.loadInnertube
  };
}

/** 1.13.4: يحل أداة yt-dlp الشغّالة ويجهّز بيئتها ووسائطها الإضافية (node runtime ليوتيوب) */
async function resolveRunner(deps) {
  const runner = await resolveYtDlp(deps);
  const env = ytdlpTmpEnv({ baseDir: deps.baseDir, env: deps.env });
  const caps = await probeYtDlpCaps(runner, { env, execFileImpl: deps.execFileImpl });
  return { ...runner, env, extraArgs: ytdlpExtraArgsFor(caps) };
}

/** يرسل الملف المنزّل: صوت كصوت، وفيديو كفيديو ثم مستند عند الفشل */
async function sendDownloaded(ctx, file, { title, label, kind }) {
  const sizeText = formatBytes(file.bytes) || '';
  const caption = `🎬 ${truncate(title || 'فيديو', 90)}${label ? `\n🎚️ ${label}` : ''}${
    sizeText ? ` · ${sizeText}` : ''
  }`;
  if (kind === 'audio') {
    const mime = file.ext === 'm4a' || file.ext === 'mp4' ? 'audio/mp4' : 'audio/mpeg';
    try {
      if (typeof ctx.sendAudio === 'function') {
        await ctx.sendAudio(file.buffer, mime);
        return true;
      }
      await ctx.outbound.send(ctx.jid, { audio: file.buffer, mimetype: mime }, { quoted: ctx.msg });
      return true;
    } catch (err) {
      ctx.logger?.warn?.({ err: err?.message }, 'فشل إرسال صوت yt-dlp، نرسله مستندًا');
    }
  } else {
    try {
      if (typeof ctx.sendVideo === 'function') {
        await ctx.sendVideo(file.buffer, caption, 'video/mp4');
        return true;
      }
      await ctx.outbound.send(ctx.jid, { video: file.buffer, mimetype: 'video/mp4', caption }, { quoted: ctx.msg });
      return true;
    } catch (err) {
      ctx.logger?.warn?.({ err: err?.message }, 'فشل إرسال فيديو yt-dlp، نرسله مستندًا');
    }
  }
  try {
    await ctx.outbound.send(
      ctx.jid,
      {
        document: file.buffer,
        mimetype: kind === 'audio' ? 'audio/mp4' : 'video/mp4',
        fileName: file.fileName || (kind === 'audio' ? 'audio.m4a' : 'video.mp4'),
        caption
      },
      { quoted: ctx.msg }
    );
    return true;
  } catch (err) {
    ctx.logger?.warn?.({ err: err?.message }, 'فشل إرسال ملف yt-dlp مستندًا');
    return false;
  }
}

/** رد برابط بديل عندما يتجاوز الملف حد واتساب (64MB) */
function replyLink(ctx, { url, title, label, size }) {
  const lines = [
    `🎬 ${truncate(title || 'الفيديو', 90)}`,
    label ? `🎚️ ${label}` : '',
    size ? `📦 الحجم: ${size}` : '',
    'الملف أكبر من 64 ميجا فما نقدر نرسله في واتساب.',
    `🔗 ${url}`
  ].filter(Boolean);
  return ctx.reply(lines.join('\n'));
}

/** إرسال مباشر برابط وسائط عبر outbound (يرجع true/false) */
async function sendByUrl(ctx, content) {
  try {
    if (!ctx.outbound?.send) return false;
    await ctx.outbound.send(ctx.jid, content, { quoted: ctx.msg });
    return true;
  } catch (err) {
    ctx.logger?.warn?.({ err: err?.message }, 'فشل إرسال وسائط yt-dlp');
    return false;
  }
}

/** تنزيل الجودة التي اختارها المستخدم من أزرار «.تحميل» وإرسالها */
async function sendSelectedFormat(ctx, token, index) {
  const entry = getFormatSelection(token);
  const format = entry?.formats?.[index];
  if (!entry || !format) {
    return ctx.reply(errFrame('انتهت صلاحية قائمة الجودات — أرسل الرابط مرة ثانية مع .تحميل', 'تحميل'));
  }
  if (format.filesize && format.filesize > YTDLP_MAX_SEND_BYTES) {
    return replyLink(ctx, {
      url: entry.webpageUrl || entry.url,
      title: entry.title,
      label: format.label,
      size: formatBytes(format.filesize)
    });
  }
  await ctx.outbound?.typing?.(ctx.jid);
  const deps = depsOf(ctx);
  try {
    const runner = await resolveRunner(deps);
    const file = await downloadFormat({
      binPath: runner.binPath,
      prefixArgs: runner.prefixArgs,
      extraArgs: runner.extraArgs,
      url: entry.url,
      formatId: format.formatId,
      env: runner.env,
      execFileImpl: deps.execFileImpl,
      tmpRoot: deps.tmpRoot
    });
    const ok = await sendDownloaded(ctx, file, { title: entry.title, label: format.label, kind: format.kind });
    if (!ok) return ctx.reply(`ما قدرنا نرسل الملف — الرابط: ${entry.webpageUrl || entry.url}`);
    return null;
  } catch (err) {
    ctx.logger?.warn?.({ err: err?.message, code: err?.code }, 'فشل تنزيل الجودة المختارة');
    if (err?.code === 'too_big') {
      return replyLink(ctx, {
        url: entry.webpageUrl || entry.url,
        title: entry.title,
        label: format.label,
        size: 'أكثر من 64 ميجا'
      });
    }
    return ctx.reply(errFrame(ytdlpErrorMessage(err), 'تحميل'));
  }
}

/**
 * يجلب جودات الرابط بـyt-dlp ويرسلها كأزرار ytfmt:token:index.
 * يرمي أي خطأ ليتعامل معه المستدعي (رسالة خطأ أو رجوع للمصادر القديمة).
 */
async function showFormats(ctx, link, { audio = false } = {}) {
  const deps = depsOf(ctx);
  const info = await fetchVideoInfo(link, deps);
  const ffmpegAvailable = await hasFfmpeg({ env: deps.env, execFileImpl: deps.execFileImpl });
  let formats = pickFormats(info, { ffmpegAvailable });
  if (audio) {
    const audioOnly = formats.filter((f) => f.kind === 'audio');
    if (audioOnly.length) formats = audioOnly;
  }
  if (!formats.length) return false;
  const token = storeFormatSelection({
    url: link,
    title: info.title,
    webpageUrl: info.webpageUrl || link,
    formats
  });
  const buttons = formats.map((f, i) => ({
    id: `ytfmt:${token}:${i}`,
    text: formatEntryLabel(f),
    emoji: f.kind === 'audio' ? '🎧' : '🎬'
  }));
  const lines = [`🎬 ${truncate(info.title || 'فيديو', 80)}`];
  if (info.duration) lines.push(`⏱️ ${formatDuration(info.duration)}`);
  if (info.uploader) lines.push(`👤 ${info.uploader}`);
  lines.push('اختر الجودة — التنزيل يبدأ بعد الاختيار:');
  await ctx.replyButtons({ title: audio ? '🎧 جودات الصوت' : '🎚️ جودات الفيديو', body: lines.join('\n'), buttons });
  return true;
}

/** زر ytfmt:<token>:<index> في المعالج ينادي هذه الدالة بنص «<token> <index>» */
export async function runQualities(ctx) {
  const rest = String(ctx.rest || '').trim();
  const sel = rest.match(/^([a-f0-9]{6,12})\s+(\d{1,2})$/i);
  if (sel) return sendSelectedFormat(ctx, sel[1], Number(sel[2]));
  const link = extractUrl(rest);
  if (!link) {
    return ctx.reply(errFrame('اكتب رابط الفيديو بعد الأمر، مثال: .تحميل https://youtu.be/xxxx', 'تحميل'));
  }
  await ctx.outbound?.typing?.(ctx.jid);
  try {
    await showFormats(ctx, link, { audio: wantsAudioOnly(rest) });
    return null;
  } catch (err) {
    ctx.logger?.warn?.({ err: err?.message, code: err?.code }, 'فشل جلب جودات yt-dlp');
    return ctx.reply(errFrame(ytdlpErrorMessage(err), 'تحميل'));
  }
}

/**
 * 1.13.4: بديل يوتيوب بمكتبة youtubei.js (npm خفيفة بلا باينري) عند فشل yt-dlp.
 * يرسل أفضل جودة بملف واحد (أو صوت m4a) برابط مباشر عبر outbound.
 */
export async function tryYoutubeJsFallback(ctx, { link, audio = false } = {}) {
  if (!isYoutubeLink(link)) return { sent: false, handled: false };
  const deps = depsOf(ctx);
  try {
    const media = await getYoutubeJsMedia(link, {
      audio,
      loadInnertube: deps.loadInnertube,
      fetchImpl: deps.fetchImpl
    });
    const caption = `🎬 ${truncate(media.title || 'يوتيوب', 90)}${media.quality ? `\n🎚️ ${media.quality}` : ''}${
      media.duration ? ` · ${formatDuration(media.duration)}` : ''
    }`;
    const content = audio
      ? { audio: { url: media.url }, mimetype: 'audio/mp4', fileName: 'audio.m4a', caption }
      : { video: { url: media.url }, mimetype: 'video/mp4', fileName: 'video.mp4', caption };
    const ok = await sendByUrl(ctx, content);
    if (ok) return { sent: true, handled: true, engine: 'youtubei.js' };
    return { sent: false, handled: false, error: { code: 'send_failed', detail: 'ما قدرنا نرسل الرابط' } };
  } catch (err) {
    ctx.logger?.warn?.({ err: err?.message, code: err?.code }, 'فشل بديل youtubei.js');
    return {
      sent: false,
      handled: false,
      error: { code: err?.code || 'failed', detail: String(err?.message || '').replace(/\s+/g, ' ').slice(0, 200) }
    };
  }
}

/**
 * «.تحميل <رابط>» جديد 1.13.2/1.13.4: يعرض جودات yt-dlp كأزرار لأي موقع.
 * يرجع { shown: true } إذا أرسل قائمة الجودات، أو { shown: false, error? } ليكمل الأمر القديم.
 */
async function showDownloadFormats(ctx) {
  const rest = String(ctx.rest || '').trim();
  const sel = rest.match(/^([a-f0-9]{6,12})\s+(\d{1,2})$/i);
  if (sel) {
    await sendSelectedFormat(ctx, sel[1], Number(sel[2]));
    return { shown: true };
  }
  const link = extractUrl(rest);
  if (!link) return { shown: false };
  await ctx.outbound?.typing?.(ctx.jid);
  try {
    const shown = await showFormats(ctx, link, { audio: wantsAudioOnly(rest) });
    return { shown };
  } catch (err) {
    ctx.logger?.warn?.({ err: err?.message, code: err?.code, detail: err?.detail }, 'فشل yt-dlp — نكمل بالبديل');
    return {
      shown: false,
      error: {
        code: err?.code || err?.name || 'failed',
        detail: String(err?.detail || err?.message || '').replace(/\s+/g, ' ').slice(0, 240)
      }
    };
  }
}

/** 1.13.4: رسالة تشخيص قصيرة للمالك توضّح سبب فشل yt-dlp (وبديل youtubei.js إن جُرّب) */
async function replyYtdlpDiag(ctx, err, jsErr) {
  const lines = [
    `⚙️ yt-dlp: ${err?.code || 'failed'}${err?.detail ? ` — ${truncate(String(err.detail), 180)}` : ''}`
  ];
  if (jsErr) {
    lines.push(`⚙️ youtubei.js: ${jsErr.code || 'failed'}${jsErr.detail ? ` — ${truncate(String(jsErr.detail), 180)}` : ''}`);
  }
  try {
    await ctx.reply(lines.join('\n'));
  } catch {
    /* التشخيص تحسيني */
  }
}

/**
 * 1.13.1: محاولة تحميل رابط بأي منصة يدعمها yt-dlp مباشرة (بلا قائمة جودات).
 * ما زالت مصدَّرة لأن أمر «.تحميل» القديم في yuki-11026.js يستعملها احتياطًا.
 * ترجع { sent: true } إذا أرسلت الوسائط، { handled: true } إذا رُد برابط (ملف أكبر من 64MB)،
 * أو { sent: false, handled: false } ليكمل الأمر للمصادر القديمة.
 */
export async function tryYtDlpDownload(ctx, { link, audio = false } = {}) {
  const url = extractUrl(link) || String(link || '').trim();
  if (!/^https?:\/\//i.test(url)) return { sent: false, handled: false };
  const deps = depsOf(ctx);
  try {
    const info = await fetchVideoInfo(url, deps);
    const ffmpegAvailable = await hasFfmpeg({ env: deps.env, execFileImpl: deps.execFileImpl });
    const formats = pickFormats(info, { ffmpegAvailable });
    const picked = audio
      ? formats.find((f) => f.kind === 'audio') || {
          kind: 'audio',
          label: 'صوت m4a',
          formatId: DEFAULT_AUDIO_FORMAT,
          ext: 'm4a',
          filesize: null
        }
      : formats.find((f) => f.kind === 'video') || {
          kind: 'video',
          label: '720p',
          formatId: DEFAULT_VIDEO_FORMAT,
          ext: 'mp4',
          filesize: null
        };
    const webpageUrl = info.webpageUrl || url;
    if (picked.filesize && picked.filesize > YTDLP_MAX_SEND_BYTES) {
      await replyLink(ctx, {
        url: webpageUrl,
        title: info.title,
        label: picked.label,
        size: formatBytes(picked.filesize)
      });
      return { sent: false, handled: true };
    }
    const runner = await resolveRunner(deps);
    const file = await downloadFormat({
      binPath: runner.binPath,
      prefixArgs: runner.prefixArgs,
      extraArgs: runner.extraArgs,
      url,
      formatId: picked.formatId,
      env: runner.env,
      execFileImpl: deps.execFileImpl,
      tmpRoot: deps.tmpRoot
    });
    const ok = await sendDownloaded(ctx, file, { title: info.title, label: picked.label, kind: picked.kind });
    if (!ok) return { sent: false, handled: false };
    return { sent: true, handled: true };
  } catch (err) {
    if (err?.code === 'too_big') {
      await replyLink(ctx, { url, title: '', label: audio ? 'صوت' : '720p', size: 'أكثر من 64 ميجا' });
      return { sent: false, handled: true };
    }
    ctx.logger?.warn?.({ err: err?.message, code: err?.code }, 'فشل yt-dlp — نكمل بالمصادر الخاصة');
    return {
      sent: false,
      handled: false,
      error: { code: err?.code || 'failed', detail: String(err?.detail || err?.message || '').slice(0, 200) }
    };
  }
}

/**
 * يبني أمر «.تحميل» الواحد: يجرّب قائمة جودات yt-dlp أولًا، وإن فشل (أو الرابط
 * مو مدعوم) يجرب بديل youtubei.js لروابط يوتيوب، ثم يكمّل بأمر «.تحميل» القديم
 * نفسه (fallbackCmd) بمصادره، وللمالك يظهر خطأ yt-dlp الحقيقي.
 */
export function buildYtdlpCommands(fallbackCmd) {
  if (!fallbackCmd || typeof fallbackCmd.run !== 'function') return [];
  return [
    {
      ...fallbackCmd,
      id: 'download',
      name: 'تحميل',
      description: 'تحميل من أي موقع يدعمه yt-dlp (يوتيوب، تيك توك، إنستغرام، فيسبوك، X، سناب، بينترست...) — يعرض الجودات بأزرار ثم ينزّل اختيارك، وإن فشل يرجع لبديل youtubei.js ثم المصادر القديمة',
      usage: '.تحميل <رابط>',
      async run(ctx) {
        const res = await showDownloadFormats(ctx);
        if (res.shown) return null;
        const rest = String(ctx.rest || '');
        const link = extractUrl(rest);
        const audio = wantsAudioOnly(rest);
        let jsFallback = null;
        if (link && isYoutubeLink(link)) {
          jsFallback = await tryYoutubeJsFallback(ctx, { link, audio });
          if (jsFallback.sent || jsFallback.handled) {
            if (ctx.isOwner && res.error) await replyYtdlpDiag(ctx, res.error);
            return null;
          }
        }
        const out = await fallbackCmd.run(ctx);
        if (ctx.isOwner && res.error) await replyYtdlpDiag(ctx, res.error, jsFallback?.error);
        return out;
      }
    }
  ];
}
