/**
 * ملف: src/lib/providers.js
 * الوظيفة: مزوّدات الأدوات العامة الاحتياطية بعد Worker محمد (dazai-chat).
 *
 * بعد فحص حيّ لنقاط النهاية في 24 ديسمبر 2026 لم يبقَ شغّالًا إلا:
 *   - الترجمة: Google Translate (النقطة العامة المجانية) — google-free
 *   - الصوت: Google Translate TTS — google-tts
 * وأُضيف في 1.7.0 (25 ديسمبر 2026) مزوّد تحميل Stellar Labs (يحتاج مفتاح
 * STELLAR_KEY): تيك توك وإنستغرام وبينترست عبر api.stellarwa.xyz.
 * أما مزوّدات الدردشة والصور والتحميل والبحث العامة التي كانت مستوحاة من
 * قائمة GataBot-MD فقد أُزيلت لأنها توقفت أو ترفض الطلبات، وتفاصيلها
 * وملاحظة الإزالة في CREDITS.md.
 *
 * الترتيب: Worker محمد أولًا (في AIClient) للدردشة والترجمة والتفريغ، ثم
 * مزوّدات هذه القائمة بالترتيب.
 */

const enc = encodeURIComponent;

const UA = 'DazaiWhatsAppBot/1.2 (+https://github.com/haiderbyte/dazai-whatsapp-bot)';

/** الإعدادات الافتراضية لقسم providers (تُدمج مع config.json) */
export const PROVIDER_DEFAULTS = Object.freeze({
  enabled: true,
  timeoutMs: 15000,
  maxAttempts: 3,
  chat: [],
  translate: ['google-free'],
  image: [],
  tts: ['nezuko-tts', 'google-tts'],
  download: ['stellar-tiktok', 'stellar-instagram', 'stellar-pinterest'],
  search: [],
  stellar: { key: '' }
});

/** نسخة مستقلة (عميقة) من الإعدادات الافتراضية */
export function defaultProvidersConfig() {
  return JSON.parse(JSON.stringify(PROVIDER_DEFAULTS));
}

/** خطأ مزوّد مع رمز واضح */
export class ProviderError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'ProviderError';
    this.code = code;
  }
}

/** تنظيف النص من محارف التحكم وحد الطول (نسخة مستقلة بلا استيراد) */
function clip(input, maxLen = 6000) {
  let s = String(input ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  s = s.replace(/\r\n/g, '\n').trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

/** يستخرج أول نص غير فارغ من مفاتيح معروفة (بعمق محدود) */
function pickText(value, keys = [], depth = 0) {
  if (typeof value === 'string') return value.trim();
  if (!value || typeof value !== 'object' || depth > 2) return '';
  for (const k of keys) {
    const v = value[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (v && typeof v === 'object') {
      const inner = pickText(v, keys, depth + 1);
      if (inner) return inner;
    }
  }
  return '';
}

/** يستخرج أول رابط https من كائن/مصفوفة/نص */
function pickUrl(value, depth = 0) {
  if (typeof value === 'string') {
    const s = value.trim();
    return /^https?:\/\//i.test(s) ? s : '';
  }
  if (!value || typeof value !== 'object' || depth > 3) return '';
  if (Array.isArray(value)) {
    for (const item of value) {
      const u = pickUrl(item, depth + 1);
      if (u) return u;
    }
    return '';
  }
  for (const k of ['url', 'link', 'download', 'dl', 'downloadUrl', 'download_url', 'hd', 'sd', 'mp4', 'mp3', 'audio', 'video', 'result', 'data']) {
    if (k in value) {
      const u = pickUrl(value[k], depth + 1);
      if (u) return u;
    }
  }
  return '';
}

/** يحوّل مصفوفة رسائل المحادثة إلى نص واحد لمزوّدات الدردشة النصية */
export function promptFromMessages(messages) {
  const list = Array.isArray(messages) ? messages : [];
  const sys = list
    .filter((m) => m?.role === 'system')
    .map((m) => clip(m.content, 2000))
    .filter(Boolean)
    .join(' ');
  const convo = list
    .filter((m) => m?.role !== 'system')
    .map((m) => `${m?.role === 'assistant' ? 'المساعد' : 'المستخدم'}: ${clip(m?.content, 4000)}`)
    .join('\n');
  const full = sys ? `${sys}\n\n${convo}` : convo;
  return clip(full, 6000);
}

/** تقسيم نص طويل إلى أجزاء متكافئة عند حدود الكلمات (لخدمة TTS) */
export function splitText(text, maxLen = 180, maxChunks = 4) {
  const s = clip(text, 4000);
  if (!s) return [];
  if (s.length <= maxLen) return [s];
  const chunks = [];
  let rest = s;
  while (rest && chunks.length < maxChunks) {
    if (rest.length <= maxLen) {
      chunks.push(rest);
      break;
    }
    let cut = rest.lastIndexOf(' ', maxLen);
    if (cut < Math.floor(maxLen * 0.5)) cut = maxLen;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return chunks.filter(Boolean);
}

/*
 * فهارس المزوّدات (نوع الخدمة → المعرّف → التعريف).
 * CHAT_PROVIDERS وIMAGE_PROVIDERS وDOWNLOAD_PROVIDERS وSEARCH_PROVIDERS
 * فارغة لأن كل مزوّداتها العامة توقفت في الفحص الحيّ (24 ديسمبر 2026).
 */
/** قاعدة Stellar Labs لتحميل الوسائط من تيك توك وإنستغرام وبينترست */
export const STELLAR_BASE = 'https://api.stellarwa.xyz';

/** منصّات Stellar المدعومة */
export const STELLAR_PLATFORMS = ['tiktok', 'instagram', 'pinterest'];

/** يقرأ مفتاح Stellar من البيئة STELLAR_KEY أو من config.providers.stellar.key */
export function stellarKey({ env = {}, cfg = {} } = {}) {
  const k = env?.STELLAR_KEY ?? cfg?.stellar?.key ?? '';
  return String(k).trim();
}

const IMAGE_EXT = /\.(?:jpe?g|png|webp|gif)(?:[?#]|$)/i;
const VIDEO_EXT = /\.(?:mp4|mov|webm|mkv)(?:[?#]|$)/i;
const AUDIO_EXT = /\.(?:mp3|m4a|ogg|wav)(?:[?#]|$)/i;

/**
 * يستخرج الوسائط من رد Stellar Labs بأي شكل شائع (data.media/url/video/
 * audio/images[] أو مصفوفة روابط أو result متداخل…). يرجع
 * { title, video, videos, images, audio } أو null إذا ما فيه وسائط.
 */
export function extractStellarMedia(json) {
  const videos = [];
  const images = [];
  const audios = [];
  let title = '';
  const add = (arr, url) => {
    if (url && !arr.includes(url)) arr.push(url);
  };
  const walk = (node, key = '', depth = 0) => {
    if (node == null || depth > 6) return;
    if (typeof node === 'string') {
      const s = node.trim();
      if (!/^https?:\/\//i.test(s)) return;
      const k = key.toLowerCase();
      if (AUDIO_EXT.test(s) || /audio|mp3|music|sound/.test(k)) return add(audios, s);
      if (IMAGE_EXT.test(s) || (/image|photo|thumb|pic|img/.test(k) && !/video/.test(k))) return add(images, s);
      if (VIDEO_EXT.test(s) || /video|mp4|hd|sd|play|stream/.test(k)) return add(videos, s);
      return add(videos, s);
    }
    if (Array.isArray(node)) {
      for (const item of node) walk(item, key, depth + 1);
      return;
    }
    if (typeof node === 'object') {
      if (!title) {
        for (const tk of ['title', 'desc', 'description', 'caption', 'name']) {
          if (typeof node[tk] === 'string' && node[tk].trim()) {
            title = node[tk].trim().slice(0, 200);
            break;
          }
        }
      }
      for (const [k, v] of Object.entries(node)) walk(v, k, depth + 1);
    }
  };
  walk(json);
  if (!videos.length && !images.length && !audios.length) return null;
  return {
    title,
    video: videos[0] || '',
    videos: videos.slice(0, 5),
    images: images.slice(0, 10),
    audio: audios[0] || ''
  };
}

function stellarBuild(platform) {
  return ({ url }, { env, cfg } = {}) => {
    const key = stellarKey({ env, cfg });
    if (!key) throw new ProviderError('missing_key', 'STELLAR_KEY غير مضبوط');
    return { url: `${STELLAR_BASE}/dl/${platform}?key=${enc(key)}&url=${enc(url)}` };
  };
}

function stellarProvider(platform, label) {
  return {
    id: `stellar-${platform}`,
    name: `Stellar Labs (${label})`,
    kind: 'download',
    media: platform,
    platform,
    needsKey: true,
    base: STELLAR_BASE,
    source: `${STELLAR_BASE}/dl/${platform}`,
    reliability: 'يحتاج مفتاح STELLAR_KEY؛ خدمة عامة قد تتوقف أو تحدّ الطلبات',
    build: stellarBuild(platform),
    extract: (json) => extractStellarMedia(json)
  };
}

export const CHAT_PROVIDERS = {};

export const TRANSLATE_PROVIDERS = {
  'google-free': {
    id: 'google-free',
    name: 'Google Translate (نقطة النهاية العامة)',
    kind: 'translate',
    base: 'https://translate.googleapis.com',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/herramientas-translate.js (عبر @vitalets/google-translate-api)',
    reliability: 'مجاني بلا مفتاح؛ نفس نقطة نهاية Google العامة المستخدمة في GataBot وقد تُقيّد الطلبات الكثيرة',
    build: ({ text, to }) => ({
      url: `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${enc(to)}&dt=t&q=${enc(text)}`
    }),
    extract: (j) => {
      if (!Array.isArray(j) || !Array.isArray(j[0])) return '';
      return j[0]
        .map((part) => (Array.isArray(part) ? String(part[0] ?? '') : ''))
        .join('')
        .trim();
    }
  }
};

export const IMAGE_PROVIDERS = {};

export const TTS_PROVIDERS = {
  // 1.12.1: مصدر الصوت الجديد من nezuko (بطلب المالك 29 ديسمبر) — أولًا ثم Google احتياطًا
  'nezuko-tts': {
    id: 'nezuko-tts',
    name: 'Nezuko TTS',
    kind: 'tts',
    base: 'https://api.nezuko-wa.web.id',
    source: 'https://api.nezuko-wa.web.id/api/tools/txt-to-voice (بطلب المالك 29 ديسمبر 2026)',
    reliability: 'مجاني بلا مفتاح؛ يحوّل نصًا عربيًا/إنجليزيًا حتى 5000 حرف ويعيد MP3 مباشرة',
    responseType: 'buffer',
    mime: 'audio/mpeg',
    singleRequest: true,
    build: ({ text, lang }) => ({
      url: `https://api.nezuko-wa.web.id/api/tools/txt-to-voice?text=${enc(text)}&lang=${enc(lang || 'ar')}`
    })
  },
  'google-tts': {
    id: 'google-tts',
    name: 'Google Translate TTS',
    kind: 'tts',
    base: 'https://translate.google.com',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/convertidor-tts.js (عبر node-gtts)',
    reliability: 'مجاني بلا مفتاح؛ نفس نقطة نهاية Google التي يستخدمها node-gtts وقد تُقيّد الطلبات الكثيرة',
    responseType: 'buffer',
    mime: 'audio/mpeg',
    build: ({ text, lang }) => ({
      url: `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${enc(lang || 'ar')}&q=${enc(text)}`,
      headers: { referer: 'https://translate.google.com/' }
    })
  }
};

export const DOWNLOAD_PROVIDERS = {
  'stellar-tiktok': stellarProvider('tiktok', 'تيك توك'),
  'stellar-instagram': stellarProvider('instagram', 'إنستغرام'),
  'stellar-pinterest': stellarProvider('pinterest', 'بينترست')
};

export const SEARCH_PROVIDERS = {};

/** كل المزوّدات في كائن واحد: kind → id → تعريف */
export const CATALOGS = {
  chat: CHAT_PROVIDERS,
  translate: TRANSLATE_PROVIDERS,
  image: IMAGE_PROVIDERS,
  tts: TTS_PROVIDERS,
  download: DOWNLOAD_PROVIDERS,
  search: SEARCH_PROVIDERS
};

/** كل المزوّدات مسطّحة (للعرض والاختبارات) */
export const ALL_PROVIDERS = Object.freeze(
  Object.assign({}, CHAT_PROVIDERS, TRANSLATE_PROVIDERS, IMAGE_PROVIDERS, TTS_PROVIDERS, DOWNLOAD_PROVIDERS, SEARCH_PROVIDERS)
);

/**
 * مركز المزوّدات: يقرأ الإعدادات وينفّذ الطلبات بالتسلسل مع تخطي
 * المزوّد الفاشل والانتقال للتالي.
 */
export class ProviderHub {
  constructor(config = {}, { fetchImpl = fetch, env = process.env } = {}) {
    this.cfg = config && typeof config === 'object' ? config : {};
    this.fetch = fetchImpl;
    this.env = env || {};
    const t = Number(this.cfg.timeoutMs);
    this.timeoutMs = Number.isFinite(t) && t > 0 ? t : PROVIDER_DEFAULTS.timeoutMs;
    const m = Number(this.cfg.maxAttempts);
    this.maxAttempts = Number.isFinite(m) && m > 0 ? Math.trunc(m) : PROVIDER_DEFAULTS.maxAttempts;
  }

  get enabled() {
    return this.cfg.enabled !== false;
  }

  /** قائمة تعريفات المزوّدات المفعّلة لنوع خدمة حسب ترتيب الإعدادات */
  list(kind) {
    const ids = Array.isArray(this.cfg[kind]) ? this.cfg[kind] : PROVIDER_DEFAULTS[kind] || [];
    const catalog = CATALOGS[kind] || {};
    return ids.map((id) => catalog[id]).filter(Boolean);
  }

  async _call(provider, input, { timeoutMs } = {}) {
    const req = provider.build(input, { env: this.env, cfg: this.cfg }) || {};
    if (!req.url) throw new ProviderError('bad_config', `${provider.id}: no url`);
    const headers = {
      accept: provider.responseType === 'buffer' ? '*/*' : 'application/json',
      'user-agent': UA,
      ...(req.headers || {})
    };
    if (req.body && !headers['content-type'] && !headers['Content-Type']) headers['content-type'] = 'application/json';
    const ms = timeoutMs || this.timeoutMs;
    let res;
    try {
      res = await this.fetch(req.url, {
        method: req.method || 'GET',
        headers,
        body: req.body,
        signal: AbortSignal.timeout(ms)
      });
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new ProviderError('timeout', `${provider.id}: timeout`);
      }
      throw new ProviderError('network', `${provider.id}: network`);
    }
    if (!res || !res.ok) {
      throw new ProviderError('http', `${provider.id}: HTTP ${res?.status || 0}`);
    }
    if (provider.responseType === 'buffer') {
      const buf = Buffer.from(await res.arrayBuffer());
      const mime = String(res.headers?.get?.('content-type') || provider.mime || 'application/octet-stream')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (!buf.length) throw new ProviderError('empty', `${provider.id}: empty`);
      return { buffer: buf, mime, provider: provider.id };
    }
    let json;
    try {
      json = await res.json();
    } catch {
      throw new ProviderError('bad_response', `${provider.id}: bad json`);
    }
    const out = provider.extract(json, input);
    const ok = typeof out === 'string' ? out.trim().length > 0 : Array.isArray(out) ? out.length > 0 : Boolean(out);
    if (!ok) throw new ProviderError('empty', `${provider.id}: empty`);
    return out;
  }

  /** محاولة أول مزوّد ينجح من قائمة المزوّدات */
  async _first(kind, input, { timeoutMs, limit, filter } = {}) {
    if (!this.enabled) throw new ProviderError('providers_disabled', 'مزوّدات الذكاء الاحتياطية متوقفة');
    let providers = this.list(kind);
    if (typeof filter === 'function') providers = providers.filter(filter);
    if (!providers.length) throw new ProviderError('no_provider', 'ما فيه مزوّد مضبوط لهذه الخدمة');
    const cap = Math.max(1, Math.min(limit ?? providers.length, providers.length));
    let lastErr = null;
    for (const p of providers.slice(0, cap)) {
      try {
        const out = await this._call(p, input, { timeoutMs });
        return { provider: p.id, providerName: p.name, out };
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new ProviderError('no_provider', 'فشلت كل المزوّدات');
  }

  /**
   * دردشة نصية: يحوّل رسائل المحادثة لنص ثم يجرّب المزوّدات بالترتيب.
   * يرجع { text, provider, providerName }.
   */
  async chat(messages, { timeoutMs } = {}) {
    const text = promptFromMessages(messages);
    if (!text) throw new ProviderError('bad_input', 'لا يوجد نص');
    const found = await this._first('chat', { text }, { timeoutMs, limit: this.maxAttempts });
    return { text: clip(found.out, 4000), provider: found.provider, providerName: found.providerName };
  }

  /** ترجمة نص إلى لغة (رمز ISO مثل en/ar) عبر مزوّدات الترجمة */
  async translate(text, { to = 'en', timeoutMs } = {}) {
    const clean = clip(text, 4000);
    if (!clean) throw new ProviderError('bad_input', 'لا يوجد نص');
    const found = await this._first('translate', { text: clean, to: String(to || 'en').toLowerCase() }, { timeoutMs });
    return { text: clip(found.out, 4000), provider: found.provider, providerName: found.providerName };
  }

  /** يحوّل استجابة نصية (JSON) إلى صورة إن أمكن (رابط أو base64) */
  async _imageFromBuffer(buffer, { timeoutMs } = {}) {
    const text = buffer.toString('utf8').trim();
    if (!text.startsWith('{') && !text.startsWith('[')) return null;
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      return null;
    }
    const pick = (v, depth = 0) => {
      if (typeof v === 'string') return v.trim();
      if (!v || typeof v !== 'object' || depth > 3) return '';
      for (const k of ['image', 'url', 'result', 'data', 'b64_json', 'base64']) {
        if (k in v) {
          const inner = pick(v[k], depth + 1);
          if (inner) return inner;
        }
      }
      return '';
    };
    const value = pick(json);
    if (!value) return null;
    if (/^https?:\/\//i.test(value)) {
      try {
        const res = await this.fetch(value, {
          headers: { 'user-agent': UA },
          signal: AbortSignal.timeout(timeoutMs || this.timeoutMs)
        });
        if (!res?.ok) return null;
        const imageBuf = Buffer.from(await res.arrayBuffer());
        if (!imageBuf.length) return null;
        const mime = String(res.headers?.get?.('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
        return { buffer: imageBuf, mime };
      } catch {
        return null;
      }
    }
    const cleanB64 = value.replace(/^data:image\/\w+;base64,/, '');
    if (cleanB64.length > 100) {
      try {
        const imageBuf = Buffer.from(cleanB64, 'base64');
        if (imageBuf.length > 64) return { buffer: imageBuf, mime: 'image/png' };
      } catch {
        return null;
      }
    }
    return null;
  }

  /** توليد صورة من وصف نصي عبر مزوّدات الصور العامة (لا يوجد مزوّد شغّال حاليًا) */
  async generateImage(prompt, { timeoutMs } = {}) {
    const p = clip(prompt, 500);
    if (!p) throw new ProviderError('bad_input', 'اكتب وصف الصورة');
    const providers = this.list('image');
    if (!this.enabled || !providers.length) throw new ProviderError('no_provider', 'ما فيه مزوّد صور شغّال حاليًا');
    let lastErr = null;
    for (const provider of providers) {
      try {
        const out = await this._call(provider, { prompt: p }, { timeoutMs: Math.max(timeoutMs || 0, 30000) });
        let buffer = out.buffer;
        let mime = out.mime;
        if (!/^image\//i.test(mime)) {
          const parsed = await this._imageFromBuffer(buffer, { timeoutMs });
          if (!parsed) throw new ProviderError('empty', `${provider.id}: not an image`);
          buffer = parsed.buffer;
          mime = parsed.mime;
        }
        return { buffer, mime, provider: provider.id, providerName: provider.name };
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new ProviderError('no_provider', 'فشلت كل مزوّدات الصور');
  }

  /** تحويل نص إلى صوت MP3؛ يقسّم النص الطويل ويجمع الأجزاء */
  async tts(text, { lang = 'ar', timeoutMs } = {}) {
    const clean = clip(text, 800);
    if (!clean) throw new ProviderError('bad_input', 'لا يوجد نص');
    const lc = String(lang || 'ar').toLowerCase();
    // 1.12.1: مزوّدات تقبل النص كاملًا في طلب واحد (nezuko حتى 5000 حرف) تُجرَّب أولًا
    try {
      const whole = await this._first(
        'tts',
        { text: clean, lang: lc },
        { timeoutMs, filter: (p) => p.singleRequest === true }
      );
      return {
        buffer: whole.out.buffer,
        mime: /^audio\//i.test(whole.out.mime || '') ? whole.out.mime : 'audio/mpeg',
        provider: whole.provider
      };
    } catch {
      /* ما فيه مزوّد نص كامل أو فشل → نجرب المزوّدات المقسّمة (Google TTS) */
    }
    const chunks = splitText(clean, 180, 4);
    const buffers = [];
    let mime = 'audio/mpeg';
    let providerId = null;
    for (const chunk of chunks) {
      const found = await this._first(
        'tts',
        { text: chunk, lang: lc },
        { timeoutMs, filter: (p) => p.singleRequest !== true }
      );
      buffers.push(found.out.buffer);
      if (/^audio\//i.test(found.out.mime)) mime = found.out.mime;
      providerId = found.provider;
    }
    return { buffer: Buffer.concat(buffers), mime, provider: providerId };
  }

  /**
   * رابط تحميل/وسائط من مزوّدات التحميل.
   * kind: 'youtube-video' | 'youtube-audio' | 'facebook' أو منصّة من
   * 'tiktok' | 'instagram' | 'pinterest'.
   * يرجع { url, media, provider, providerName } لمزوّد يعطي رابطًا مباشرًا،
   * أو { video, images, audio, title, platform, provider, providerName }
   * لمزوّد Stellar.
   */
  async download({ url, kind = 'youtube-video' } = {}, { timeoutMs } = {}) {
    if (!url || !/^https?:\/\//i.test(String(url))) throw new ProviderError('bad_input', 'رابط غير صالح');
    const k = String(kind || '').toLowerCase();
    const media = ['tiktok', 'instagram', 'pinterest', 'facebook'].includes(k)
      ? k
      : /audio/i.test(k)
        ? 'audio'
        : 'video';
    const providers = this.list('download').filter((p) => p.media === media);
    if (!this.enabled || !providers.length) throw new ProviderError('no_provider', 'ما فيه مزوّد تحميل شغّال حاليًا');
    let lastErr = null;
    for (const provider of providers) {
      try {
        const out = await this._call(
          provider,
          { url: String(url), media },
          { timeoutMs: Math.max(timeoutMs || 0, 20000) }
        );
        if (typeof out === 'string' && /^https?:\/\//i.test(out)) {
          return { url: out, media, provider: provider.id, providerName: provider.name };
        }
        if (out && typeof out === 'object' && (out.video || out.images?.length || out.audio)) {
          return {
            ...out,
            media,
            platform: provider.platform || media,
            provider: provider.id,
            providerName: provider.name
          };
        }
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new ProviderError('no_provider', 'فشلت كل مزوّدات التحميل');
  }

  /** بحث ويب سريع عبر مزوّدات البحث (لا يوجد مزوّد شغّال حاليًا) */
  async webSearch(query, { timeoutMs } = {}) {
    const q = clip(query, 200);
    if (!q) throw new ProviderError('bad_input', 'اكتب شيئًا للبحث عنه');
    const found = await this._first('search', { query: q }, { timeoutMs });
    return { results: Array.isArray(found.out) ? found.out : [], provider: found.provider, providerName: found.providerName };
  }
}
