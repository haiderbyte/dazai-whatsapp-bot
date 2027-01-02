/**
 * ملف: src/plugins/ytdlp.js
 * الوظيفة (1.13.0): أمرا يوتيوب عبر yt-dlp:
 *   - «.جودات <رابط>»: يعرض جودات الفيديو مع الحجم كأزرار (فيديو بملف واحد حتى
 *     720p + صوت m4a)، والاختيار ينزّل الجودة ويرسلها (≤64MB) ثم ينظّف المؤقت.
 *   - «.يوتيوب <رابط> [صوت]»: يحمّل بـyt-dlp أولًا، وإن فشل يرجع للمصادر
 *     القديمة (oceansaver في downloads.js).
 */
import { errFrame } from '../lib/frames.js';
import { truncate } from '../lib/text.js';
import { downloadErrorMessage, fetchYoutubeLink, youtubeId } from './downloads.js';
import {
  DEFAULT_AUDIO_FORMAT,
  DEFAULT_VIDEO_FORMAT,
  YTDLP_MAX_SEND_BYTES,
  downloadFormat,
  ensureYtDlp,
  fetchVideoInfo,
  formatBytes,
  formatDuration,
  formatEntryLabel,
  getFormatSelection,
  hasFfmpeg,
  pickFormats,
  storeFormatSelection,
  ytdlpErrorMessage
} from '../lib/ytdlp.js';

/** الأسماء التي يحجزها أمرا yt-dlp (تُستثنى من أوامر Yuki القديمة في السجل) */
export const YTDLP_NAMES = ['يوتيوب', 'يتيوب', 'youtube', 'yt', 'جودات', 'جوده', 'جودات_يوتيوب', 'qualities', 'ytformats'];

/** يستخرج أول رابط http(s) من النص (وينظّف علامات الترقيم في آخره) */
export function extractUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s<>"']+/i);
  if (!m) return '';
  return m[0].replace(/[)\]}.,،;؛]+$/g, '');
}

/** هل طلب المستخدم الصوت فقط؟ (.يوتيوب صوت <رابط>) */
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
    tmpRoot: d.tmpRoot
  };
}

/** يرسل الملف المنزّل: صوت كصوت، وفيديو كفيديو ثم مستند عند الفشل */
async function sendDownloaded(ctx, file, { title, label, kind }) {
  const sizeText = formatBytes(file.bytes) || '';
  const caption = `🎬 ${truncate(title || 'فيديو يوتيوب', 90)}${label ? `\n🎚️ ${label}` : ''}${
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

/** تنزيل الجودة التي اختارها المستخدم من أزرار «.جودات» وإرسالها */
async function sendSelectedFormat(ctx, token, index) {
  const entry = getFormatSelection(token);
  const format = entry?.formats?.[index];
  if (!entry || !format) {
    return ctx.reply(errFrame('انتهت صلاحية قائمة الجودات — أرسل الرابط مرة ثانية مع .جودات', 'جودات'));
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
    const { binPath } = await ensureYtDlp(deps);
    const file = await downloadFormat({
      binPath,
      url: entry.url,
      formatId: format.formatId,
      env: deps.env,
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
    return ctx.reply(errFrame(ytdlpErrorMessage(err), 'جودات'));
  }
}

/** «.جودات <رابط>» — قائمة الجودات بأزرار، أو اختيار جودة بعد الضغط على زر */
export async function runQualities(ctx) {
  const rest = String(ctx.rest || '').trim();
  const sel = rest.match(/^([a-f0-9]{6,12})\s+(\d{1,2})$/i);
  if (sel) return sendSelectedFormat(ctx, sel[1], Number(sel[2]));
  const link = extractUrl(rest);
  if (!link) {
    return ctx.reply(errFrame('اكتب رابط الفيديو بعد الأمر، مثال: .جودات https://youtu.be/xxxx', 'جودات'));
  }
  await ctx.outbound?.typing?.(ctx.jid);
  const deps = depsOf(ctx);
  try {
    const info = await fetchVideoInfo(link, deps);
    const ffmpegAvailable = await hasFfmpeg({ env: deps.env, execFileImpl: deps.execFileImpl });
    const formats = pickFormats(info, { ffmpegAvailable });
    if (!formats.length) {
      return ctx.reply(errFrame('ما لقيت جودات قابلة للتحميل لهذا الرابط. جرّب .تحميل مباشرة.', 'جودات'));
    }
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
    return ctx.replyButtons({ title: '🎚️ جودات الفيديو', body: lines.join('\n'), buttons });
  } catch (err) {
    ctx.logger?.warn?.({ err: err?.message, code: err?.code }, 'فشل جلب جودات yt-dlp');
    return ctx.reply(errFrame(ytdlpErrorMessage(err), 'جودات'));
  }
}

/** «.يوتيوب <رابط> [صوت]» — yt-dlp أولًا ثم المصادر القديمة عند الفشل */
export async function runYoutube(ctx) {
  const rest = String(ctx.rest || '').trim();
  const link = extractUrl(rest);
  if (!link) {
    return ctx.reply(errFrame('اكتب رابط يوتيوب بعد الأمر، مثال: .يوتيوب https://youtu.be/xxxx', 'يوتيوب'));
  }
  const audio = wantsAudioOnly(rest);
  const deps = depsOf(ctx);
  await ctx.outbound?.typing?.(ctx.jid);
  let ytErrorOccurred = null;
  try {
    const info = await fetchVideoInfo(link, deps);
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
    const webpageUrl = info.webpageUrl || link;
    if (picked.filesize && picked.filesize > YTDLP_MAX_SEND_BYTES) {
      return replyLink(ctx, {
        url: webpageUrl,
        title: info.title,
        label: picked.label,
        size: formatBytes(picked.filesize)
      });
    }
    const { binPath } = await ensureYtDlp(deps);
    const file = await downloadFormat({
      binPath,
      url: link,
      formatId: picked.formatId,
      env: deps.env,
      execFileImpl: deps.execFileImpl,
      tmpRoot: deps.tmpRoot
    });
    const ok = await sendDownloaded(ctx, file, { title: info.title, label: picked.label, kind: picked.kind });
    if (!ok) return ctx.reply(`ما قدرنا نرسل الملف — الرابط: ${webpageUrl}`);
    return null;
  } catch (err) {
    ytErrorOccurred = err;
    if (err?.code === 'too_big') {
      return replyLink(ctx, { url: link, title: '', label: audio ? 'صوت' : '720p', size: 'أكثر من 64 ميجا' });
    }
    ctx.logger?.warn?.({ err: err?.message, code: err?.code }, 'فشل yt-dlp — نجرب المصادر القديمة');
  }
  // المسار الاحتياطي: نفس مصدر يوتيوب القديم (oceansaver في downloads.js)
  if (!youtubeId(link)) {
    return ctx.reply(errFrame(ytdlpErrorMessage(ytErrorOccurred || 'failed'), 'يوتيوب'));
  }
  try {
    const out = await fetchYoutubeLink(link, audio ? 'mp3' : '360', { fetchImpl: deps.fetchImpl });
    if (out.audio) {
      await ctx.outbound.send(
        ctx.jid,
        { audio: { url: out.url }, mimetype: 'audio/mpeg' },
        { quoted: ctx.msg }
      );
      return null;
    }
    await ctx.outbound.send(
      ctx.jid,
      {
        video: { url: out.url },
        mimetype: 'video/mp4',
        caption: `🎬 ${truncate(out.title || 'فيديو يوتيوب', 80)}`
      },
      { quoted: ctx.msg }
    );
    return null;
  } catch (fallbackErr) {
    ctx.logger?.warn?.({ err: fallbackErr?.message, code: fallbackErr?.code }, 'فشل مسار يوتيوب الاحتياطي');
    const msg = fallbackErr?.code ? downloadErrorMessage(fallbackErr) : ytdlpErrorMessage(ytErrorOccurred || 'failed');
    return ctx.reply(errFrame(msg, 'يوتيوب'));
  }
}

/**
 * 1.13.1: محاولة تحميل رابط بأي منصة يدعمها yt-dlp (يوتيوب، تيك توك، إنستغرام،
 * فيسبوك، تويتر/X، سناب شات، بينترست...) — يستخدمها أمر «.تحميل» قبل مصادره الخاصة.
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
    const { binPath } = await ensureYtDlp(deps);
    const file = await downloadFormat({
      binPath,
      url,
      formatId: picked.formatId,
      env: deps.env,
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
    return { sent: false, handled: false };
  }
}

export const ytdlpCommands = [
  {
    id: 'ytQualities',
    name: 'جودات',
    aliases: ['جوده', 'جودات_يوتيوب', 'qualities', 'ytformats'],
    category: 'tools',
    description: 'جودات الفيديو من أي موقع يدعمه yt-dlp (يوتيوب، تيك توك، إنستغرام، فيسبوك، X، سناب، بينترست...) مع الحجم — اختر الجودة',
    usage: '.جودات <رابط>',
    async run(ctx) {
      return runQualities(ctx);
    }
  },
  {
    id: 'youtube',
    name: 'يوتيوب',
    aliases: ['يتيوب', 'yt', 'youtube'],
    category: 'tools',
    description: 'تحميل فيديو أو صوت يوتيوب (yt-dlp أولًا ثم المصادر القديمة)',
    usage: '.يوتيوب <رابط> | .يوتيوب صوت <رابط>',
    async run(ctx) {
      return runYoutube(ctx);
    }
  }
];
