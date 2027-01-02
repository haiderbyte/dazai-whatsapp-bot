/**
 * ملف: src/lib/youtube-js.js
 * الوظيفة (1.13.4): بديل خفيف بلا باينري لتحميل يوتيوب عبر مكتبة youtubei.js (Innertube).
 *   - يُستخدم احتياطيًا في «.تحميل <رابط يوتيوب>» عندما يفشل yt-dlp (تعذّر تنزيل الأداة
 *     أو تشغيلها على السيرفر أو رفض يوتيوب لطلبه).
 *   - يجلب أفضل جودة بملف واحد (فيديو+صوت mp4 حتى 720p) أو صوت m4a، ويرجّع رابطًا
 *     مباشرًا (googlevideo) بعد فك التشفير بمشغّل youtubei.js.
 *   - المكتبة تُستدعى كـimport ديناميكي حتى لا يتعطل البوت إن لم تُثبَّت بعد.
 */

/** يستخرج معرّف فيديو يوتيوب (11 حرفًا) من رابط أو نص */
export function youtubeVideoId(input) {
  const raw = String(input || '').trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
  const m = raw.match(
    /(?:youtu\.be\/|youtube\.com\/(?:watch\?[^#]*v=|embed\/|shorts\/|live\/|v\/)|[?&]v=)([a-zA-Z0-9_-]{11})/
  );
  return m ? m[1] : null;
}

/** هل الرابط يوتيوب؟ */
export function isYoutubeLink(input) {
  return Boolean(youtubeVideoId(input)) || /^(https?:\/\/)?(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(String(input || ''));
}

/** خيارات اختيار الجودة بالترتيب: الأفضل أولًا */
export function youtubeJsFormatOptions(audio = false) {
  if (audio) {
    return [
      { type: 'audio', quality: 'best', format: 'mp4' },
      { type: 'audio', quality: 'best' }
    ];
  }
  return [
    { type: 'video+audio', quality: '720p', format: 'mp4' },
    { type: 'video+audio', quality: '480p', format: 'mp4' },
    { type: 'video+audio', quality: '360p', format: 'mp4' },
    { type: 'video+audio', quality: 'best', format: 'mp4' },
    { type: 'video+audio', quality: 'best' }
  ];
}

function jsError(code, message) {
  const e = new Error(message || code);
  e.code = code;
  return e;
}

/**
 * يجلب وسائط يوتيوب عبر youtubei.js.
 * يرجع { videoId, title, author, duration, url, quality, itag, kind } أو يرمي خطأ برمز:
 *   unsupported | js_unavailable | no_format | failed
 * loadInnertube: حقن للاختبارات (يرجع { Innertube }) بدل الاستيراد الحقيقي.
 */
export async function getYoutubeJsMedia(link, { audio = false, loadInnertube, fetchImpl, lang = 'ar', location = 'YE' } = {}) {
  const videoId = youtubeVideoId(link);
  if (!videoId) throw jsError('unsupported', 'bad_youtube_link');
  let mod;
  try {
    mod = loadInnertube ? await loadInnertube() : await import('youtubei.js');
  } catch (err) {
    throw jsError('js_unavailable', err?.message || 'youtubei.js not installed');
  }
  const Innertube = mod?.Innertube || mod?.default?.Innertube;
  if (typeof Innertube?.create !== 'function') throw jsError('js_unavailable', 'Innertube missing');
  const config = { retrieve_player: true, lang, location };
  if (typeof fetchImpl === 'function') config.fetch = fetchImpl;
  const yt = await Innertube.create(config);
  const info = await yt.getBasicInfo(videoId);
  const basic = info?.basic_info || {};
  const title = String(basic.title || '').trim().slice(0, 120);
  const author = String(basic.author || '').trim().slice(0, 60);
  const duration = Number(basic.duration || 0);
  let format = null;
  let lastErr = null;
  for (const opt of youtubeJsFormatOptions(audio)) {
    try {
      const f = info.chooseFormat(opt);
      if (f) {
        format = f;
        break;
      }
    } catch (err) {
      lastErr = err;
    }
  }
  if (!format) throw jsError('no_format', lastErr?.message || 'no format');
  let url = '';
  try {
    if (typeof format.decipher === 'function') url = await format.decipher(yt.session?.player);
    if (!url) url = String(format.url || '');
  } catch (err) {
    throw jsError('failed', err?.message || 'decipher failed');
  }
  if (!/^https?:\/\//i.test(url)) throw jsError('failed', 'empty url');
  const quality = String(format.quality_label || format.quality || (audio ? 'صوت' : 'فيديو')).trim();
  return {
    videoId,
    title,
    author,
    duration,
    url,
    quality,
    itag: format.itag || null,
    kind: audio ? 'audio' : 'video'
  };
}
