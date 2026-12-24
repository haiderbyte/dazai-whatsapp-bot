/**
 * ملف: src/lib/providers.js
 * الوظيفة: مزوّدات الذكاء والأدوات العامة المستوحاة من قائمة GataBot-MD
 *         (config.js → global.apis وglobal.APIs + إضافات الإضافات) لتكون
 *         بديلًا احتياطيًا بعد Worker محمد (dazai-chat): دردشة، ترجمة، توليد صور،
 *         صوت TTS، تحميل فيسبوك/يوتيوب، وبحث ويب.
 *
 * الترتيب: نحاول Worker محمد أولًا (في AIClient)، ثم مزوّدات هذه القائمة بالترتيب.
 * الأمان: لا ننسخ أي مفاتيح خاصة من مستودع GataBot (مفاتيح Perplexity وOpenAI
 * الموجودة هناك لم تُستخدم). نستخدم فقط نقاط النهاية العامة والمفاتيح العامة
 * المنشورة في ملف إعدادات GataBot العام (GataDios…)، وكلها قابلة للتجاوز عبر
 * متغيرات البيئة (GATA_*) أو config.json → providers.keys.
 * الموثوقية: كلها خدمات مجتمعية مجانية بلا ضمان؛ قد تتوقف أو تحدّ الطلبات في أي وقت.
 */

const enc = encodeURIComponent;

const UA = 'DazaiWhatsAppBot/1.2 (+https://github.com/haiderbyte/dazai-whatsapp-bot)';

/**
 * مفاتيح عامة منشورة في ملف إعدادات GataBot-MD العام (master/config.js، ديسمبر 2026).
 * ليست مفاتيح خاصة بأحد؛ هي مفاتيح مشتركة لمزوّدات بوتات واتساب العامة، وقد تُقيَّد أو تتوقف.
 * الأولوية: متغير البيئة ثم config.json → providers.keys ثم هذه القيم الافتراضية.
 */
export const PUBLIC_SAMPLE_KEYS = Object.freeze({
  lolhuman: 'GataDiosV3',
  stellar: 'GataDios',
  neoxr: 'GataDios',
  skizo: 'GataDios',
  exonity: 'GataDios',
  fgmods: 'elrebelde21'
});

/** أسماء متغيرات البيئة التي تتجاوز مفاتيح المزوّدات */
export const PROVIDER_KEY_ENV = Object.freeze({
  lolhuman: 'GATA_LOLHUMAN_KEY',
  stellar: 'GATA_STELLAR_KEY',
  neoxr: 'GATA_NEOXR_KEY',
  skizo: 'GATA_SKIZO_KEY',
  exonity: 'GATA_EXONITY_KEY',
  fgmods: 'GATA_FGMODS_KEY'
});

/** الإعدادات الافتراضية لقسم providers (تُدمج مع config.json) */
export const PROVIDER_DEFAULTS = Object.freeze({
  enabled: true,
  timeoutMs: 15000,
  maxAttempts: 3,
  chat: ['starlight-gemini', 'delirius-gptweb', 'tanakadomp-deepseek', 'vihangayt-chatgpt', 'akuari-gpt', 'lolhuman-openai', 'luminai'],
  translate: ['google-free', 'lolhuman-translate'],
  image: ['eliasar-text2img'],
  tts: ['google-tts'],
  download: [
    'delirius-ytmp3',
    'stellar-ytmp3',
    'neoxr-ytmp3',
    'delirius-ytmp4',
    'siputzx-ytmp4',
    'stellar-ytmp4',
    'neoxr-ytmp4',
    'dorratz-facebook',
    'delirius-facebook',
    'agatz-facebook',
    'neoxr-facebook'
  ],
  search: ['delirius-google'],
  keys: { lolhuman: '', stellar: '', neoxr: '', skizo: '', exonity: '', fgmods: '' }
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

/**
 * فهرس المزوّدات (نوع الخدمة → المعرّف → التعريف).
 * كل تعريف يحمل: الاسم، مصدره في GataBot-MD، ملاحظة الموثوقية، وطريقة البناء والاستخراج.
 * لا تُطبع الروابط الكاملة مع المفاتيح في رسائل الخطأ (نستخدم معرّف المزوّد فقط).
 */
export const CHAT_PROVIDERS = {
  'starlight-gemini': {
    id: 'starlight-gemini',
    name: 'Starlight Gemini',
    kind: 'chat',
    base: 'https://apis-starlights-team.koyeb.app',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/herramientas-gemini.js',
    reliability: 'مجاني بلا مفتاح؛ استضافة Koyeb مجتمعية وقد يتوقف دون إشعار',
    build: ({ text }) => ({
      url: `https://apis-starlights-team.koyeb.app/starlight/gemini?text=${enc(text)}`
    }),
    extract: (j) => pickText(j, ['result', 'text', 'response', 'message', 'data'])
  },
  'delirius-gptweb': {
    id: 'delirius-gptweb',
    name: 'Delirius GPT Web',
    kind: 'chat',
    base: 'https://api.delirius.store',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/herramientas-chatGPT.js',
    reliability: 'مجاني بلا مفتاح (global.apis في GataBot)؛ خدمة مجتمعية قد تحدّ الطلبات أو تتوقف',
    build: ({ text }) => ({
      url: `https://api.delirius.store/ia/gptweb?text=${enc(text)}`
    }),
    extract: (j) => pickText(j, ['gpt', 'result', 'response', 'text', 'message'])
  },
  'tanakadomp-deepseek': {
    id: 'tanakadomp-deepseek',
    name: 'Tanakadomp DeepSeek',
    kind: 'chat',
    base: 'https://archive-ui.tanakadomp.biz.id',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/herramientas-deepseek.js',
    reliability: 'مجاني بلا مفتاح؛ خادم مجتمعي غير رسمي وقد يتوقف',
    build: ({ text }) => ({
      url: `https://archive-ui.tanakadomp.biz.id/ai/deepseek?text=${enc(text)}`
    }),
    extract: (j) => pickText(j, ['result', 'text', 'response', 'message'])
  },
  'vihangayt-chatgpt': {
    id: 'vihangayt-chatgpt',
    name: 'Vihangayt ChatGPT',
    kind: 'chat',
    base: 'https://vihangayt.me',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/herramientas-chatgpt-Voz.js',
    reliability: 'مجاني بلا مفتاح؛ قد يتوقف أو يعيد بيانات فارغة',
    build: ({ text }) => ({
      url: `https://vihangayt.me/tools/chatgpt?q=${enc(text)}`
    }),
    extract: (j) => pickText(j, ['data', 'result', 'text', 'response', 'message'])
  },
  'akuari-gpt': {
    id: 'akuari-gpt',
    name: 'Akuari GPT',
    kind: 'chat',
    base: 'https://api.akuari.my.id',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/herramientas-chatgpt-Voz.js',
    reliability: 'مجاني بلا مفتاح؛ خدمة قديمة وقد تتوقف',
    build: ({ text }) => ({
      url: `https://api.akuari.my.id/ai/gpt?chat=${enc(text)}`
    }),
    extract: (j) => pickText(j, ['respon', 'result', 'response', 'text'])
  },
  'lolhuman-openai': {
    id: 'lolhuman-openai',
    name: 'LolHuman OpenAI',
    kind: 'chat',
    base: 'https://api.lolhuman.xyz/api',
    keyId: 'lolhuman',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/config.js',
    reliability: 'مفتاح عام مشترك من GataBot (GataDiosV3)؛ يُقيَّد كثيرًا حسب الحصة وقد يرفض الطلبات',
    build: ({ text }, ctx) => ({
      url: `https://api.lolhuman.xyz/api/openai?apikey=${enc(ctx.key('lolhuman'))}&text=${enc(text)}`
    }),
    extract: (j) => pickText(j, ['result', 'text', 'response'])
  },
  luminai: {
    id: 'luminai',
    name: 'Luminai',
    kind: 'chat',
    base: 'https://luminai.my.id',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/_chatbot.js',
    reliability: 'مجاني بلا مفتاح؛ خدمة مجتمعية قد تبطئ أو تتوقف',
    build: ({ text }) => ({
      url: 'https://luminai.my.id',
      method: 'POST',
      body: JSON.stringify({ content: text, user: 'dazai', prompt: '', webSearchMode: false })
    }),
    extract: (j) => pickText(j, ['result', 'text', 'response', 'message'])
  }
};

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
  },
  'lolhuman-translate': {
    id: 'lolhuman-translate',
    name: 'LolHuman Translate',
    kind: 'translate',
    base: 'https://api.lolhuman.xyz/api',
    keyId: 'lolhuman',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/herramientas-translate.js',
    reliability: 'مفتاح عام مشترك من GataBot (GataDiosV3)؛ حصة محدودة وقد يرفض الطلبات',
    build: ({ text, to }, ctx) => ({
      url: `https://api.lolhuman.xyz/api/translate/auto/${enc(to)}?apikey=${enc(ctx.key('lolhuman'))}&text=${enc(text)}`
    }),
    extract: (j) => pickText(j, ['result', 'translated', 'text', 'response'])
  }
};

export const IMAGE_PROVIDERS = {
  'eliasar-text2img': {
    id: 'eliasar-text2img',
    name: 'Eliasar Text2Img',
    kind: 'image',
    base: 'https://eliasar-yt-api.vercel.app',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/herramientas-dallE.js',
    reliability: 'مجاني بلا مفتاح على Vercel؛ يبطئ أحيانًا أو يتوقف',
    responseType: 'buffer',
    mime: 'image/jpeg',
    build: ({ prompt }) => ({
      url: `https://eliasar-yt-api.vercel.app/api/ai/text2img?prompt=${enc(prompt)}`
    })
  }
};

export const TTS_PROVIDERS = {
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
  'delirius-ytmp3': {
    id: 'delirius-ytmp3',
    name: 'Delirius YouTube MP3',
    kind: 'download',
    media: 'audio',
    base: 'https://api.delirius.store',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/descargas-yt_play.js',
    reliability: 'مجاني بلا مفتاح؛ يعتمد على سارعات يوتيوب وقد يتوقف',
    build: ({ url }) => ({ url: `https://api.delirius.store/download/ytmp3?url=${enc(url)}` }),
    extract: (j) => (j?.status === false ? '' : pickUrl(j?.data?.download) || pickUrl(j?.data) || pickUrl(j?.urls))
  },
  'delirius-ytmp4': {
    id: 'delirius-ytmp4',
    name: 'Delirius YouTube MP4',
    kind: 'download',
    media: 'video',
    base: 'https://api.delirius.store',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/descargas-yt_play.js',
    reliability: 'مجاني بلا مفتاح؛ قد يتوقف أو يبطئ',
    build: ({ url }) => ({ url: `https://api.delirius.store/download/ytmp4?url=${enc(url)}` }),
    extract: (j) => (j?.status === false ? '' : pickUrl(j?.data?.download) || pickUrl(j?.data) || pickUrl(j?.urls))
  },
  'siputzx-ytmp4': {
    id: 'siputzx-ytmp4',
    name: 'Siputzx YouTube MP4',
    kind: 'download',
    media: 'video',
    base: 'https://api.siputzx.my.id',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/descargas-yt_play.js',
    reliability: 'مجاني بلا مفتاح؛ خدمة مجتمعية قد تتوقف',
    build: ({ url }) => ({ url: `https://api.siputzx.my.id/api/d/ytmp4?url=${enc(url)}` }),
    extract: (j) => pickUrl(j?.dl) || pickUrl(j?.data) || pickUrl(j?.result)
  },
  'stellar-ytmp3': {
    id: 'stellar-ytmp3',
    name: 'Stellar YouTube MP3',
    kind: 'download',
    media: 'audio',
    base: 'https://api.stellarwa.xyz',
    keyId: 'stellar',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/descargas-yt_play.js',
    reliability: 'مفتاح عام مشترك من GataBot (GataDios)؛ حصة محدودة وقد يتوقف',
    build: ({ url }, ctx) => ({
      url: `https://api.stellarwa.xyz/dow/ytmp3?url=${enc(url)}&key=${enc(ctx.key('stellar'))}`
    }),
    extract: (j) => pickUrl(j?.data?.dl) || pickUrl(j?.data) || pickUrl(j?.result)
  },
  'stellar-ytmp4': {
    id: 'stellar-ytmp4',
    name: 'Stellar YouTube MP4',
    kind: 'download',
    media: 'video',
    base: 'https://api.stellarwa.xyz',
    keyId: 'stellar',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/descargas-yt_play.js',
    reliability: 'مفتاح عام مشترك من GataBot (GataDios)؛ حصة محدودة وقد يتوقف',
    build: ({ url }, ctx) => ({
      url: `https://api.stellarwa.xyz/dow/ytmp4?url=${enc(url)}&key=${enc(ctx.key('stellar'))}`
    }),
    extract: (j) => pickUrl(j?.data?.dl) || pickUrl(j?.data) || pickUrl(j?.result)
  },
  'neoxr-ytmp3': {
    id: 'neoxr-ytmp3',
    name: 'Neoxr YouTube MP3',
    kind: 'download',
    media: 'audio',
    base: 'https://api.neoxr.eu/api',
    keyId: 'neoxr',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/descargas-yt_play.js',
    reliability: 'مفتاح عام مشترك من GataBot (GataDios)؛ حصة يومية محدودة وقد يرفض الطلبات',
    build: ({ url }, ctx) => ({
      url: `https://api.neoxr.eu/api/youtube?url=${enc(url)}&type=audio&quality=128kbps&apikey=${enc(ctx.key('neoxr'))}`
    }),
    extract: (j) => pickUrl(j?.data?.url) || pickUrl(j?.data)
  },
  'neoxr-ytmp4': {
    id: 'neoxr-ytmp4',
    name: 'Neoxr YouTube MP4',
    kind: 'download',
    media: 'video',
    base: 'https://api.neoxr.eu/api',
    keyId: 'neoxr',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/descargas-yt_play.js',
    reliability: 'مفتاح عام مشترك من GataBot (GataDios)؛ حصة يومية محدودة وقد يرفض الطلبات',
    build: ({ url }, ctx) => ({
      url: `https://api.neoxr.eu/api/youtube?url=${enc(url)}&type=video&quality=720p&apikey=${enc(ctx.key('neoxr'))}`
    }),
    extract: (j) => pickUrl(j?.data?.url) || pickUrl(j?.data)
  },
  'dorratz-facebook': {
    id: 'dorratz-facebook',
    name: 'Dorratz Facebook',
    kind: 'download',
    media: 'facebook',
    base: 'https://api.dorratz.com',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/descargas-facebook.js',
    reliability: 'مجاني بلا مفتاح؛ يعيد جودات 1080p/720p/غيرها وقد يتوقف',
    build: ({ url }) => ({ url: `https://api.dorratz.com/fbvideo?url=${enc(url)}` }),
    extract: (j) => {
      const arr = Array.isArray(j) ? j.filter((v) => typeof v?.url === 'string' && /^https?:\/\//i.test(v.url)) : [];
      if (!arr.length) return '';
      const best =
        arr.find((v) => /1080p/i.test(String(v.resolution || ''))) ||
        arr.find((v) => /720p/i.test(String(v.resolution || ''))) ||
        arr[0];
      return best.url;
    }
  },
  'delirius-facebook': {
    id: 'delirius-facebook',
    name: 'Delirius Facebook',
    kind: 'download',
    media: 'facebook',
    base: 'https://api.delirius.store',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/descargas-facebook.js',
    reliability: 'مجاني بلا مفتاح؛ قد يتوقف أو يقيّد الطلبات',
    build: ({ url }) => ({ url: `https://api.delirius.store/download/facebook?url=${enc(url)}` }),
    extract: (j) => pickUrl(j?.urls?.[0]) || pickUrl(j?.data) || pickUrl(j?.result)
  },
  'agatz-facebook': {
    id: 'agatz-facebook',
    name: 'Agatz Facebook',
    kind: 'download',
    media: 'facebook',
    base: 'https://api.agatz.xyz',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/descargas-facebook.js',
    reliability: 'مجاني بلا مفتاح؛ يعيد hd/sd وقد يتوقف',
    build: ({ url }) => ({ url: `https://api.agatz.xyz/api/facebook?url=${enc(url)}` }),
    extract: (j) => pickUrl(j?.data?.hd) || pickUrl(j?.data?.sd) || pickUrl(j?.data)
  },
  'neoxr-facebook': {
    id: 'neoxr-facebook',
    name: 'Neoxr Facebook',
    kind: 'download',
    media: 'facebook',
    base: 'https://api.neoxr.eu/api',
    keyId: 'neoxr',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/descargas-facebook.js',
    reliability: 'مفتاح عام مشترك من GataBot (GataDios)؛ حصة محدودة وقد يرفض الطلبات',
    build: ({ url }, ctx) => ({
      url: `https://api.neoxr.eu/api/fb?url=${enc(url)}&apikey=${enc(ctx.key('neoxr'))}`
    }),
    extract: (j) => {
      if (j?.status === false) return '';
      const arr = Array.isArray(j?.data) ? j.data : [];
      const hd = arr.find((v) => /hd/i.test(String(v?.quality || '')));
      const pick = hd || arr[0];
      return pickUrl(pick?.url) || pickUrl(pick);
    }
  }
};

export const SEARCH_PROVIDERS = {
  'delirius-google': {
    id: 'delirius-google',
    name: 'Delirius Google Search',
    kind: 'search',
    base: 'https://api.delirius.store',
    source: 'https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/buscador-google.js',
    reliability: 'مجاني بلا مفتاح؛ نتائج Google عبر وسيط مجتمعي وقد يتوقف',
    build: ({ query }) => ({ url: `https://api.delirius.store/search/googlesearch?query=${enc(query)}` }),
    extract: (j) => {
      const arr = Array.isArray(j?.data) ? j.data : [];
      return arr
        .map((r) => ({
          title: String(r?.title || '').trim(),
          url: String(r?.url || r?.link || '').trim(),
          description: String(r?.description || r?.snippet || '').trim()
        }))
        .filter((r) => r.title || r.url)
        .slice(0, 6);
    }
  }
};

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
 * مركز المزوّدات: يقرأ الإعدادات، يحلّ المفاتيح، وينفّذ الطلبات بالتسلسل
 * مع تخطي المزوّد الفاشل والانتقال للتالي.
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

  /** مفتاح المزوّد: بيئة ← إعدادات المستخدم ← المفتاح العام المنشور في GataBot */
  key(id) {
    const envName = PROVIDER_KEY_ENV[id];
    if (envName && this.env?.[envName]) return String(this.env[envName]).trim();
    const fromCfg = this.cfg?.keys?.[id];
    if (fromCfg && String(fromCfg).trim()) return String(fromCfg).trim();
    return PUBLIC_SAMPLE_KEYS[id] || '';
  }

  /** قائمة تعريفات المزوّدات المفعّلة لنوع خدمة حسب ترتيب الإعدادات */
  list(kind) {
    const ids = Array.isArray(this.cfg[kind]) ? this.cfg[kind] : PROVIDER_DEFAULTS[kind] || [];
    const catalog = CATALOGS[kind] || {};
    return ids.map((id) => catalog[id]).filter(Boolean);
  }

  async _call(provider, input, { timeoutMs } = {}) {
    const req = provider.build(input, { key: (id) => this.key(id) }) || {};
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

  /** توليد صورة من وصف نصي عبر مزوّدات الصور العامة */
  async generateImage(prompt, { timeoutMs } = {}) {
    const p = clip(prompt, 500);
    if (!p) throw new ProviderError('bad_input', 'اكتب وصف الصورة');
    const providers = this.list('image');
    if (!this.enabled || !providers.length) throw new ProviderError('no_provider', 'ما فيه مزوّد صور مضبوط');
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
    const chunks = splitText(clean, 180, 4);
    const buffers = [];
    let mime = 'audio/mpeg';
    let providerId = null;
    for (const chunk of chunks) {
      const found = await this._first('tts', { text: chunk, lang: String(lang || 'ar').toLowerCase() }, { timeoutMs });
      buffers.push(found.out.buffer);
      if (/^audio\//i.test(found.out.mime)) mime = found.out.mime;
      providerId = found.provider;
    }
    return { buffer: Buffer.concat(buffers), mime, provider: providerId };
  }

  /**
   * extraction رابط تحميل مباشر من مزوّدات التحميل.
   * kind: 'youtube-audio' | 'youtube-video' | 'facebook'
   */
  async download({ url, kind = 'youtube-video' } = {}, { timeoutMs } = {}) {
    if (!url || !/^https?:\/\//i.test(String(url))) throw new ProviderError('bad_input', 'رابط غير صالح');
    const media = kind === 'facebook' ? 'facebook' : /audio/i.test(String(kind)) ? 'audio' : 'video';
    const providers = this.list('download').filter((p) => p.media === media);
    if (!this.enabled || !providers.length) throw new ProviderError('no_provider', 'ما فيه مزوّد تحميل لهذا النوع');
    let lastErr = null;
    for (const provider of providers) {
      try {
        const link = await this._call(provider, { url: String(url) }, { timeoutMs: Math.max(timeoutMs || 0, 20000) });
        if (typeof link === 'string' && /^https?:\/\//i.test(link)) {
          return { url: link, media, provider: provider.id, providerName: provider.name };
        }
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new ProviderError('no_provider', 'فشلت كل مزوّدات التحميل');
  }

  /** بحث ويب سريع عبر مزوّدات البحث */
  async webSearch(query, { timeoutMs } = {}) {
    const q = clip(query, 200);
    if (!q) throw new ProviderError('bad_input', 'اكتب شيئًا للبحث عنه');
    const found = await this._first('search', { query: q }, { timeoutMs });
    return { results: Array.isArray(found.out) ? found.out : [], provider: found.provider, providerName: found.providerName };
  }
}
