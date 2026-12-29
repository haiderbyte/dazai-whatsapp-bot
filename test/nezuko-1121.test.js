/**
 * ملف: test/nezuko-1121.test.js
 * اختبارات 1.12.1 (بطلب المالك 29 ديسمبر): مصادر nezuko الجديدة:
 *  - .فيس: parseNezukoFacebook (nezuko facebook-api أولًا)
 *  - .انستا: parseNezukoInstagram + fetchInstagram (nezuko أولًا ثم YukiBot-MD)
 *  - .بين: الاسم الأساسي بدل .بينترست + parseNezukoPinterest + fetchPinterest + قائمة اختيار
 *  - .سناب: أمر تحميل سناب شات
 *  - .فيلم: بطاقة الفيلم بأزرار الجودات واختيار الجودة
 *  - .حمل: تحميل عام all-download-media-v3 + احتياطي .تحميل
 *  - .تطبيق (apk): app-download + app-search
 *  - .اغنيه: أغنية MP3 من يوتيوب ميوزك مع أزرار الجودة
 *  - .كتاب: book-search + book-download (EPUB/PDF/TXT) بدل المصدر القديم
 *  - .تيك: parseNezukoTiktok + مصدر nezuko أولًا
 *  - .تحسين: image-upscale (POST multipart)
 *  - .كلب: مصدر nezuko dog-image أولًا
 *  - توجيه أزرار film:/pin:/app:/music:/book: عبر معالج الرسائل
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import { buildFullMenu } from '../src/plugins/general.js';
import { MessageHandler } from '../src/handler.js';
import {
  parseNezukoInstagram,
  parseNezukoPinterest,
  parseNezukoTiktok,
  fetchInstagram,
  fetchPinterest,
  clearDownloadCache,
  NEZUKO_INSTAGRAM_API,
  NEZUKO_PINTEREST_API
} from '../src/plugins/downloads.js';
import {
  yuki11026Commands,
  parseNezukoFacebook,
  parseAllMediaV3,
  parseAppDownload,
  parseYtMusic,
  parseUpscaleResult,
  movieQualityToken,
  movieQualityButtons,
  musicQualityButtons,
  bookFormatButtons,
  fetchPinterestMediaItems,
  clearPinCache,
  clearBookCache
} from '../src/plugins/yuki-11026.js';

function jsonRes(obj, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => obj, text: async () => JSON.stringify(obj) };
}

function makeCtx(over = {}) {
  const calls = [];
  const ctx = {
    cfg: { prefixes: ['.'], botName: 'دزاري' },
    jid: 'g1@g.us',
    groupId: 'g1@g.us',
    sender: '967711111111@s.whatsapp.net',
    mentions: [],
    args: [],
    rest: '',
    reply: async (text) => {
      calls.push({ type: 'reply', text: String(text) });
      return text;
    },
    panel: async (title, lines, opts = {}) => {
      calls.push({ type: 'panel', title, lines: lines || [], opts });
      return true;
    },
    replyList: async (spec) => {
      calls.push({ type: 'list', spec });
      return true;
    },
    outbound: {
      send: async (_jid, content) => {
        calls.push({ type: 'send', content });
        return null;
      },
      typing: async () => {}
    },
    logger: { warn() {}, debug() {} },
    ...over
  };
  return { ctx, calls };
}

const FB_SAMPLE = {
  download: 'https://video-iad6-1.xx.fbcdn.net/hd.mp4',
  quality: {
    hd: 'https://video-iad6-1.xx.fbcdn.net/hd.mp4',
    sd: 'https://video-iad3-2.xx.fbcdn.net/sd.mp4'
  },
  success: true,
  url: 'https://www.facebook.com/watch/?v=10153231379946729'
};

const IG_SAMPLE = {
  success: true,
  creator: 'Monte Dev',
  type: 'reel',
  shortcode: 'DgYFb1mtnCr',
  caption: 'مقطع تجريبي',
  author: { username: 'tester', avatar: 'https://scontent.cdninstagram.com/avatar.jpg' },
  count: 1,
  items: [
    {
      index: 1,
      kind: 'video',
      download_url: 'https://scontent.cdninstagram.com/video.mp4?_nc=1',
      cover_url: 'https://scontent.cdninstagram.com/cover.jpg',
      preview_url: 'https://scontent.cdninstagram.com/video.mp4?_nc=1'
    }
  ]
};

const PIN_SAMPLE = {
  download: 'https://i.pinimg.com/originals/1.jpg',
  success: true,
  title: 'Pinterest Image',
  type: 'image'
};

const TT_SAMPLE = {
  success: true,
  title: 'how many frogs did you find?',
  author: 'tiktok',
  quality: 'HD',
  qualities: {
    hd: 'https://api.nezuko-wa.web.id/api/download/tiktok-api?dl=HDTOKEN',
    sd: 'https://api.nezuko-wa.web.id/api/download/tiktok-api?dl=SDTOKEN'
  },
  download: 'https://api.nezuko-wa.web.id/api/download/tiktok-api?dl=HDTOKEN'
};

const MOVIE_SAMPLE = {
  success: true,
  type: 'movie',
  id: '562',
  slug: 'inception-1',
  title: 'Inception',
  title_ar: null,
  year: '2010',
  rating: 8.8,
  votes: 10,
  runtime_minutes: 152,
  quality: 'BluRay - 1080p',
  language: 'الإنجليزية',
  translation: 'العربية',
  genres: ['اكشن', 'مغامرة', 'خيال علمي'],
  poster: 'https://img.example/poster.jpg',
  story: 'فيلم تجريبي عن الأحلام.',
  downloads: [
    { quality: '1080p', server: 'S39', size: '2.7 GB', size_bytes: 2899102925, url: 'https://cdn.example/1080.mp4' },
    { quality: '720p', server: 'S39', size: '1.4 GB', size_bytes: 1503238554, url: 'https://cdn.example/720.mp4' },
    { quality: '480p', server: 'S39', size: '727.2 MB', size_bytes: 762524467, url: 'https://cdn.example/480.mp4' }
  ],
  best: { quality: '1080p', size: '2.7 GB', url: 'https://cdn.example/1080.mp4' }
};

const ALL_SAMPLE = {
  success: true,
  platform: 'youtube',
  title: 'Rick Astley - Never Gonna Give You Up',
  author: 'Rick Astley',
  duration: 213,
  duration_formatted: '3:33',
  video: 'https://rr6.googlevideo.com/videoplayback',
  audio: 'https://rr6.googlevideo.com/audio',
  thumbnail: 'https://i.ytimg.com/vi/x/sddefault.jpg',
  medias: [
    { type: 'video', label: 'video with audio', quality: '360p', ext: 'mp4', size: '11.28 MB', byte_size: 11829048, url: 'https://rr6.googlevideo.com/videoplayback' },
    { type: 'video', label: 'video only (no audio)', quality: '2160p', ext: 'webm', size: '342.00 MB', byte_size: 358608461, url: 'https://rr6.googlevideo.com/video-only' }
  ]
};

const APP_SAMPLE = {
  success: true,
  package: 'com.whatsapp',
  name: 'WhatsApp Messenger',
  developer: 'WhatsApp Inc.',
  version: '2.26.49.1',
  size_bytes: 119372545,
  size: '114 MB',
  md5: 'be76577b5a75dbad293292dac600b148',
  parts_count: 1,
  parts: [{ type: 'apk', file: 'com.whatsapp.apk', size: '114 MB', url: 'https://api.nezuko-wa.web.id/api/download/app-download?package=com.whatsapp&file=1&part=apk' }],
  total_size: '114 MB',
  complete: true,
  download_url: 'https://api.nezuko-wa.web.id/api/download/app-download?package=com.whatsapp&file=1&part=apk'
};

const MUSIC_SAMPLE = {
  success: true,
  info: {
    video_id: 'kjQFbcafk8I',
    title: 'Forever & Always (Piano Version)',
    artist: 'Taylor Swift',
    album: "Fearless (Taylor's Version)",
    year: 2021,
    duration: '4:28',
    seconds: 268,
    thumbnail: 'https://yt3.googleusercontent.com/x=w544-h544',
    watch_url: 'https://www.youtube.com/watch?v=kjQFbcafk8I',
    music_url: 'https://music.youtube.com/watch?v=kjQFbcafk8I'
  },
  audio: [
    {
      index: 1,
      quality: '128kbps',
      format: 'mp3',
      size: '4.1 MB',
      filename: 'Forever & Always - Taylor Swift.mp3',
      download_url: 'https://api.nezuko-wa.web.id/api/download/youtube-music-download?id=kjQFbcafk8I&proxy=1'
    },
    {
      index: 2,
      quality: '320kbps',
      format: 'mp3',
      size: '10.1 MB',
      filename: 'Forever & Always - Taylor Swift (320).mp3',
      download_url: 'https://api.nezuko-wa.web.id/api/download/youtube-music-download?id=kjQFbcafk8I&proxy=1&q=320'
    }
  ],
  download: {
    url: 'https://api.nezuko-wa.web.id/api/download/youtube-music-download?id=kjQFbcafk8I&proxy=1',
    format: 'mp3',
    quality: '128kbps',
    size: '4.1 MB'
  }
};

const BOOK_SAMPLE = {
  success: true,
  count: 2,
  results: [
    {
      id: '1661',
      title: 'The Adventures of Sherlock Holmes',
      author: 'Arthur Conan Doyle',
      downloads: 59054,
      epub_available: true,
      links: {
        cover: 'https://api.nezuko-wa.web.id/api/download/book-download?id=1661&format=cover',
        epub: 'https://api.nezuko-wa.web.id/api/download/book-download?id=1661&format=epub',
        pdf: 'https://api.nezuko-wa.web.id/api/download/book-download?id=1661&format=pdf',
        txt: 'https://api.nezuko-wa.web.id/api/download/book-download?id=1661&format=txt'
      }
    },
    {
      id: '2852',
      title: 'The Hound of the Baskervilles',
      author: 'Arthur Conan Doyle',
      downloads: 14461,
      links: { epub: 'https://api.nezuko-wa.web.id/api/download/book-download?id=2852&format=epub' }
    }
  ]
};

test('1.12.1: parseNezukoFacebook يستخرج hd/sd من شكل nezuko', () => {
  const out = parseNezukoFacebook(FB_SAMPLE);
  assert.equal(out.video, FB_SAMPLE.quality.hd);
  assert.equal(parseNezukoFacebook({ success: false }), null);
  assert.equal(parseNezukoFacebook(null), null);
});

test('1.12.1: .فيس يستخدم مصدر nezuko أولًا ويرسل الفيديو', async () => {
  const cmd = yuki11026Commands.find((c) => c.id === 'facebook');
  let called = '';
  const fetchImpl = async (url) => {
    called = String(url);
    return jsonRes(FB_SAMPLE);
  };
  const { ctx, calls } = makeCtx({ rest: 'https://www.facebook.com/watch/?v=10153231379946729', fetchImpl });
  await cmd.run(ctx);
  assert.ok(called.startsWith('https://api.nezuko-wa.web.id/api/download/facebook-api?url='));
  const sent = calls.find((c) => c.type === 'send');
  assert.ok(sent);
  assert.equal(sent.content.video.url, FB_SAMPLE.quality.hd);
});

test('1.12.1: parseNezukoInstagram — ريل وفيديو وكاروسيل صور', () => {
  const reel = parseNezukoInstagram(IG_SAMPLE);
  assert.equal(reel.video, IG_SAMPLE.items[0].download_url);
  assert.deepEqual(reel.images, []);
  assert.ok(reel.title.includes('مقطع'));
  const carousel = parseNezukoInstagram({
    success: true,
    items: [
      { kind: 'image', download_url: 'https://cdn.example/1.jpg' },
      { kind: 'image', download_url: 'https://cdn.example/2.jpg' }
    ]
  });
  assert.equal(carousel.video, null);
  assert.deepEqual(carousel.images, ['https://cdn.example/1.jpg', 'https://cdn.example/2.jpg']);
  assert.equal(parseNezukoInstagram({ success: false }), null);
});

test('1.12.2: fetchInstagram يسأل المصادر بالتوازي وأول نجاح يفوز (nezuko ضمنها)', async () => {
  clearDownloadCache();
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    return jsonRes(IG_SAMPLE);
  };
  const out = await fetchInstagram('https://www.instagram.com/reel/DgYFb1mtnCr/', { fetchImpl });
  assert.ok(urls.length >= 1);
  assert.ok(urls.some((u) => u.startsWith(NEZUKO_INSTAGRAM_API + '?url=')));
  assert.equal(out.video, IG_SAMPLE.items[0].download_url);

  clearDownloadCache();
  const urls2 = [];
  const fetchImpl2 = async (url) => {
    urls2.push(String(url));
    if (String(url).startsWith(NEZUKO_INSTAGRAM_API)) return jsonRes({ success: false, message: 'fail' });
    return jsonRes({ status: true, data: [{ url: 'https://cdn.other/ig2.mp4' }] });
  };
  const out2 = await fetchInstagram('https://www.instagram.com/reel/Dhh0ji9hWme/', { fetchImpl: fetchImpl2 });
  assert.ok(urls2.length >= 2);
  assert.equal(out2.video, 'https://cdn.other/ig2.mp4');
});

test('1.12.1: parseNezukoPinterest + fetchPinterest يستخدم nezuko أولًا', async () => {
  const items = parseNezukoPinterest(PIN_SAMPLE);
  assert.equal(items.length, 1);
  assert.equal(items[0].url, PIN_SAMPLE.download);
  assert.equal(items[0].type, 'image');
  assert.deepEqual(parseNezukoPinterest({ success: false }), []);

  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    return jsonRes(PIN_SAMPLE);
  };
  const out = await fetchPinterest('https://www.pinterest.com/pin/123/', { fetchImpl });
  assert.equal(urls.length, 1);
  assert.ok(urls[0].startsWith(NEZUKO_PINTEREST_API + '?url='));
  assert.deepEqual(out.images, [PIN_SAMPLE.download]);
  assert.equal(out.video, null);
});

test('1.12.1: .بين الاسم الأساسي وبينترست مرادف غير ظاهر في القائمة', () => {
  const reg = buildRegistry();
  assert.equal(reg.findByName('بين').id, 'pinterest');
  assert.equal(reg.findByName('بينترست').id, 'pinterest');
  const cmd = reg.findById('pinterest');
  assert.equal(cmd.name, 'بين');
  const menu = buildFullMenu(reg, { isOwner: true, isGroup: true, isAdmin: true }).join('\n');
  assert.ok(menu.includes('.بين'));
  assert.ok(!menu.includes('.بينترست'));
});

test('1.12.1: .بين مع عدة وسائط يعرض قائمة اختيار ثم يرسل المختار', async () => {
  clearPinCache();
  const cmd = yuki11026Commands.find((c) => c.id === 'pinterest');
  const multi = {
    success: true,
    title: 'ألبوم قهوة',
    items: [
      { type: 'image', url: 'https://i.pinimg.com/1.jpg' },
      { type: 'video', url: 'https://v.pinimg.com/2.mp4' }
    ]
  };
  const fetchImpl = async () => jsonRes(multi);
  const { ctx, calls } = makeCtx({ rest: 'https://www.pinterest.com/pin/999/', fetchImpl });
  await cmd.run(ctx);
  const listCall = calls.find((c) => c.type === 'list');
  assert.ok(listCall, 'المتوقع قائمة اختيار');
  const rows = listCall.spec.sections.flatMap((s) => s.rows);
  assert.deepEqual(rows.map((r) => r.id), ['pin:pick:0', 'pin:pick:1']);
  assert.ok(String(listCall.spec.body).includes('بينترست'));

  const second = makeCtx({ rest: 'pick 1', fetchImpl });
  await cmd.run(second.ctx);
  const sent = second.calls.find((c) => c.type === 'send');
  assert.ok(sent);
  assert.equal(sent.content.video.url, 'https://v.pinimg.com/2.mp4');
});

test('1.12.1: fetchPinterestMediaItems يرجع عناصر nezuko', async () => {
  const items = await fetchPinterestMediaItems('https://www.pinterest.com/pin/5/', async () => jsonRes(PIN_SAMPLE));
  assert.equal(items.length, 1);
  assert.equal(items[0].url, PIN_SAMPLE.download);
});

test('1.12.1: parseAllMediaV3 + أمر .حمل', async () => {
  const parsed = parseAllMediaV3(ALL_SAMPLE);
  assert.equal(parsed.video, ALL_SAMPLE.video);
  assert.equal(parsed.platform, 'youtube');
  assert.equal(parseAllMediaV3({ success: false }), null);

  const cmd = yuki11026Commands.find((c) => c.id === 'allMedia');
  assert.ok(cmd);
  assert.equal(cmd.name, 'حمل');
  const { ctx, calls } = makeCtx({ rest: 'https://youtu.be/dQw4w9WgXcQ', fetchImpl: async () => jsonRes(ALL_SAMPLE) });
  await cmd.run(ctx);
  const sent = calls.find((c) => c.type === 'send');
  assert.ok(sent);
  assert.equal(sent.content.video.url, ALL_SAMPLE.video);
});

test('1.12.1: .تحميل يستخدم مصدر nezuko العام كاحتياطي عند فشل المسار الخاص', async () => {
  const cmd = yuki11026Commands.find((c) => c.id === 'download');
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    if (String(url).includes('all-download-media-v3')) return jsonRes(ALL_SAMPLE);
    return jsonRes({ status: false, message: 'مصدر قديم فشل' });
  };
  const { ctx, calls } = makeCtx({ rest: 'https://vt.tiktok.com/xyz/', fetchImpl });
  await cmd.run(ctx);
  assert.ok(urls.some((u) => u.includes('all-download-media-v3')));
  assert.ok(calls.some((c) => c.type === 'send' && c.content.video && c.content.video.url === ALL_SAMPLE.video));
});

test('1.12.1: parseAppDownload + .تطبيق بالمعرّف وبالاسم', async () => {
  const app = parseAppDownload(APP_SAMPLE);
  assert.equal(app.packageName, 'com.whatsapp');
  assert.equal(app.version, '2.26.49.1');
  assert.equal(app.url, APP_SAMPLE.download_url);
  assert.equal(parseAppDownload({ success: false }), null);

  const cmd = yuki11026Commands.find((c) => c.id === 'appDownload');
  assert.ok(cmd);
  assert.equal(cmd.name, 'تطبيق');
  assert.ok(cmd.aliases.includes('apk'));

  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(String(url));
    return jsonRes(APP_SAMPLE);
  };
  const { ctx, calls } = makeCtx({ rest: 'com.whatsapp', fetchImpl });
  await cmd.run(ctx);
  assert.ok(urls[0].startsWith('https://api.nezuko-wa.web.id/api/download/app-download?package=com.whatsapp'));
  const panel = calls.find((c) => c.type === 'panel');
  assert.ok(panel);
  assert.ok(panel.lines.join('\n').includes(APP_SAMPLE.download_url));

  const searchFetch = async (url) => {
    if (String(url).includes('/api/search/app-search')) {
      return jsonRes({
        success: true,
        results: [
          { package: 'com.whatsapp', name: 'WhatsApp Messenger', developer: 'WhatsApp Inc.', size: '114 MB' },
          { package: 'com.whatsapp.w4b', name: 'WhatsApp Business', developer: 'WhatsApp Inc.', size: '60 MB' }
        ]
      });
    }
    return jsonRes(APP_SAMPLE);
  };
  const search = makeCtx({ rest: 'واتساب', fetchImpl: searchFetch });
  await cmd.run(search.ctx);
  const list = search.calls.find((c) => c.type === 'list');
  assert.ok(list);
  const rowIds = list.spec.sections.flatMap((s) => s.rows).map((r) => r.id);
  assert.deepEqual(rowIds, ['app:pick:com.whatsapp', 'app:pick:com.whatsapp.w4b']);

  const picked = makeCtx({ rest: 'pick com.whatsapp', fetchImpl: searchFetch });
  await cmd.run(picked.ctx);
  assert.ok(picked.calls.some((c) => c.type === 'panel' && c.lines.join('\n').includes(APP_SAMPLE.download_url)));
});

test('1.12.1: بطاقة الفيلم وأزرار الجودات وتحميل الجودة المختارة', async () => {
  assert.equal(movieQualityToken('1080p'), '1080p');
  const buttons = movieQualityButtons(MOVIE_SAMPLE);
  assert.deepEqual(buttons.map((b) => b.id), ['film:q:562:1080p', 'film:q:562:720p', 'film:q:562:480p']);

  const cmd = yuki11026Commands.find((c) => c.id === 'movie');
  assert.ok(cmd);
  assert.equal(cmd.name, 'فيلم');

  const fetchImpl = async (url) => {
    if (String(url).includes('/api/search/movies-search')) {
      return jsonRes({
        success: true,
        results: [{ id: '562', title: 'Inception', year: '2010', quality: 'BluRay', rating: 8.8 }]
      });
    }
    return jsonRes(MOVIE_SAMPLE);
  };

  const card = makeCtx({ rest: '562', fetchImpl });
  await cmd.run(card.ctx);
  const panel = card.calls.find((c) => c.type === 'panel');
  assert.ok(panel, 'المتوقع بطاقة الفيلم');
  assert.deepEqual(panel.opts.buttons.map((b) => b.id), ['film:q:562:1080p', 'film:q:562:720p', 'film:q:562:480p']);
  assert.ok(panel.lines.join('\n').includes('1080p'));

  const dl = makeCtx({ rest: 'q 562 1080p', fetchImpl });
  await cmd.run(dl.ctx);
  const reply = dl.calls.find((c) => c.type === 'reply');
  assert.ok(reply);
  assert.ok(reply.text.includes('https://cdn.example/1080.mp4'));

  const byName = makeCtx({ rest: 'inception', fetchImpl });
  await cmd.run(byName.ctx);
  assert.ok(byName.calls.some((c) => c.type === 'panel' && c.opts.buttons?.length === 3));
});

test('1.12.1: .سناب يرسل فيديو السناب من nezuko', async () => {
  const cmd = yuki11026Commands.find((c) => c.id === 'snapchat');
  assert.ok(cmd);
  assert.equal(cmd.name, 'سناب');
  let called = '';
  const fetchImpl = async (url) => {
    called = String(url);
    return jsonRes({
      success: true,
      data: { download: 'https://rr2---sn.example/videoplayback', size: 'Unknown', title: 'مقطع سناب' }
    });
  };
  const { ctx, calls } = makeCtx({ rest: 'https://t.snapchat.com/abc123', fetchImpl });
  await cmd.run(ctx);
  assert.ok(called.startsWith('https://api.nezuko-wa.web.id/api/download/snapchat?url='));
  const sent = calls.find((c) => c.type === 'send');
  assert.ok(sent);
  assert.equal(sent.content.video.url, 'https://rr2---sn.example/videoplayback');
});

test('1.12.1: .اغنيه — أغنية يوتيوب ميوزك بأزرار الجودة ثم اختيار الجودة', async () => {
  const song = parseYtMusic(MUSIC_SAMPLE);
  assert.equal(song.videoId, 'kjQFbcafk8I');
  assert.equal(song.title, 'Forever & Always (Piano Version)');
  assert.equal(song.artist, 'Taylor Swift');
  assert.equal(song.audios.length, 2);
  assert.deepEqual(musicQualityButtons(song).map((b) => b.id), ['music:q:kjQFbcafk8I:0', 'music:q:kjQFbcafk8I:1']);
  assert.equal(parseYtMusic({ success: false }), null);

  const cmd = yuki11026Commands.find((c) => c.id === 'ytMusic');
  assert.ok(cmd);
  assert.equal(cmd.name, 'اغنيه');
  assert.ok(cmd.aliases.includes('يوتيوب_اغاني'));

  let called = '';
  const fetchImpl = async (url) => {
    called = String(url);
    return jsonRes(MUSIC_SAMPLE);
  };

  const single = { ...MUSIC_SAMPLE, audio: [MUSIC_SAMPLE.audio[0]] };
  const one = makeCtx({ rest: 'https://youtu.be/kjQFbcafk8I', fetchImpl: async (url) => { called = String(url); return jsonRes(single); } });
  await cmd.run(one.ctx);
  assert.ok(called.includes('youtube-music-download?id='));
  const oneSend = one.calls.find((c) => c.type === 'send');
  assert.ok(oneSend);
  assert.equal(oneSend.content.audio.url, MUSIC_SAMPLE.audio[0].download_url);

  const card = makeCtx({ rest: 'https://youtu.be/kjQFbcafk8I', fetchImpl });
  await cmd.run(card.ctx);
  const panel = card.calls.find((c) => c.type === 'panel');
  assert.ok(panel);
  assert.deepEqual(panel.opts.buttons.map((b) => b.id), ['music:q:kjQFbcafk8I:0', 'music:q:kjQFbcafk8I:1']);

  const pick = makeCtx({ rest: 'q kjQFbcafk8I 1', fetchImpl });
  await cmd.run(pick.ctx);
  const pickSend = pick.calls.find((c) => c.type === 'send');
  assert.ok(pickSend);
  assert.equal(pickSend.content.audio.url, MUSIC_SAMPLE.audio[1].download_url);
});

test('1.12.1: .كتاب — بحث book-search ثم بطاقة بأزرار الصيغ ثم تحميل الصيغة', async () => {
  clearBookCache();
  const cmd = yuki11026Commands.find((c) => c.id === 'bookDownload');
  assert.ok(cmd);
  assert.equal(cmd.name, 'كتاب');
  const reg = buildRegistry();
  assert.equal(reg.findByName('كتاب').id, 'bookDownload');

  const fetchImpl = async () => jsonRes(BOOK_SAMPLE);
  const search = makeCtx({ rest: 'sherlock holmes', fetchImpl });
  await cmd.run(search.ctx);
  const list = search.calls.find((c) => c.type === 'list');
  assert.ok(list);
  const rowIds = list.spec.sections.flatMap((s) => s.rows).map((r) => r.id);
  assert.deepEqual(rowIds, ['book:pick:1661', 'book:pick:2852']);

  const card = makeCtx({ rest: 'pick 1661', fetchImpl });
  await cmd.run(card.ctx);
  const panel = card.calls.find((c) => c.type === 'panel');
  assert.ok(panel, 'المتوقع بطاقة الكتاب');
  assert.deepEqual(panel.opts.buttons.map((b) => b.id), ['book:1661:epub', 'book:1661:pdf', 'book:1661:txt']);
  assert.deepEqual(bookFormatButtons('1661').map((b) => b.id), ['book:1661:epub', 'book:1661:pdf', 'book:1661:txt']);

  const dl = makeCtx({ rest: '1661 epub', fetchImpl });
  await cmd.run(dl.ctx);
  const doc = dl.calls.find((c) => c.type === 'send' && c.content.document);
  assert.ok(doc);
  assert.ok(doc.content.document.url.includes('book-download?id=1661&format=epub'));
  assert.equal(doc.content.mimetype, 'application/epub+zip');
});

test('1.12.1: parseNezukoTiktok + استخدامه أولًا في .تيك', async () => {
  const out = parseNezukoTiktok(TT_SAMPLE);
  assert.equal(out.video, TT_SAMPLE.qualities.hd);
  assert.ok(out.title.includes('frogs'));
  assert.equal(parseNezukoTiktok({ success: false }), null);
  assert.equal(parseNezukoTiktok({ code: 0, data: { play: 'x' } }), null);

  const reg = buildRegistry();
  const tik = reg.findByName('تيك');
  assert.equal(tik.id, 'tiktok');
  const { ctx, calls } = makeCtx({ rest: 'https://vt.tiktok.com/xyz/', fetchImpl: async () => jsonRes(TT_SAMPLE) });
  await tik.run(ctx);
  const sent = calls.find((c) => c.type === 'send');
  assert.ok(sent);
  assert.equal(sent.content.video.url, TT_SAMPLE.qualities.hd);
});

test('1.12.1: parseUpscaleResult + أمر .تحسين يرفع الصورة ويرسل المحسّنة', async () => {
  assert.equal(parseUpscaleResult({ success: true, url: 'https://cdn.example/up.jpg' }).url, 'https://cdn.example/up.jpg');
  assert.equal(parseUpscaleResult({ success: true, result: { image_url: 'https://cdn.example/up2.jpg' } }).url, 'https://cdn.example/up2.jpg');
  assert.equal(parseUpscaleResult({ success: false }), null);

  const cmd = yuki11026Commands.find((c) => c.id === 'imageUpscale');
  assert.ok(cmd);
  assert.equal(cmd.name, 'تحسين');

  let seen = null;
  const fetchImpl = async (url, init = {}) => {
    seen = { url: String(url), method: init.method, hasForm: typeof init.body?.append === 'function' };
    return jsonRes({ success: true, url: 'https://cdn.example/upscaled.jpg', width: 2048, height: 2048 });
  };
  const buffer = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const { ctx, calls } = makeCtx({
    rest: '4',
    args: ['4'],
    quoted: { imageMessage: { mimetype: 'image/jpeg' } },
    downloadMedia: async () => ({ buffer, mimetype: 'image/jpeg' }),
    fetchImpl
  });
  await cmd.run(ctx);
  assert.ok(seen);
  assert.equal(seen.url, 'https://api.nezuko-wa.web.id/api/tools/image-upscale');
  assert.equal(seen.method, 'POST');
  assert.equal(seen.hasForm, true);
  const sent = calls.find((c) => c.type === 'send');
  assert.ok(sent);
  assert.equal(sent.content.image.url, 'https://cdn.example/upscaled.jpg');
});

test('1.12.1: .كلب يستخدم مصدر nezuko dog-image أولًا', async () => {
  const reg = buildRegistry();
  const dog = reg.findByName('كلب');
  assert.ok(dog);
  const { ctx, calls } = makeCtx({ fetchImpl: async () => jsonRes({ success: true, url: 'https://images.dog.ceo/breeds/poodle/1.jpg' }) });
  await dog.run(ctx);
  const img = calls.find((c) => c.type === 'send' && c.content && c.content.image);
  assert.ok(img);
  assert.equal(img.content.image.url, 'https://images.dog.ceo/breeds/poodle/1.jpg');
});

test('1.12.1: أزرار film:/pin:/app:/music:/book: تُوجّه إلى أوامرها عبر معالج الرسائل', async () => {
  const calls = [];
  const sock = {
    user: { id: '967755555555@s.whatsapp.net' },
    groupMetadata: async () => ({ subject: 'مجموعة', participants: [] }),
    sendMessage: async () => ({ key: { id: 'S' } }),
    sendPresenceUpdate: async () => {}
  };
  const outbound = {
    sendText: async () => ({}),
    sendButtons: async () => ({}),
    sendList: async () => ({}),
    sendListSafe: async () => ({}),
    typing: async () => {},
    send: async () => ({})
  };
  const registry = {
    list: [],
    findById: () => null,
    resolveCommandText: () => null,
    findByName: (name) => ({
      id: 'stub',
      name,
      async run(ctx) {
        calls.push({ name: ctx.name, rawName: ctx.rawName, rest: ctx.rest, args: ctx.args });
      }
    })
  };
  const services = {
    groups: { get: () => ({ muted: [], antilink: false }) },
    outbound,
    runtime: { stats: {}, chats: new Set() },
    economy: { addMissionProgress() {}, getUser: () => ({}), addPoints() {} },
    registry,
    limiters: { commands: { check: () => ({ allowed: true, retryAfterMs: 0 }) }, ai: { check: () => ({ allowed: true }) } },
    cooldowns: { remaining: () => 0, set() {} },
    ai: {},
    images: {},
    access: null,
    saveConfig() {}
  };
  const cfg = {
    prefixes: ['.'],
    botName: 'دزاري',
    timezone: 'Asia/Aden',
    owners: ['967778668253'],
    limits: { maxMessageLength: 3500, maxMediaBytes: 1048576, maxConcurrentTasks: 5 },
    groups: { defaults: {} },
    viewOnceAutoSave: false
  };
  const logger = { debug() {}, warn() {}, error() {}, info() {} };
  const handler = new MessageHandler({ sock, cfg, logger, services });

  const press = async (rowId, id) => {
    await handler.handleMessage({
      key: { remoteJid: 'g1@g.us', participant: '967711111111@s.whatsapp.net', id, fromMe: false },
      message: { listResponseMessage: { singleSelectReply: { selectedRowId: rowId } } }
    });
  };
  await press('film:q:562:1080p', 'B1');
  await press('film:s:562', 'B2');
  await press('pin:pick:2', 'B3');
  await press('app:pick:com.whatsapp', 'B4');
  await press('music:q:kjQFbcafk8I:1', 'B5');
  await press('book:pick:1661', 'B6');
  await press('book:1661:epub', 'B7');

  assert.deepEqual(calls.map((c) => c.name), ['فيلم', 'فيلم', 'بين', 'تطبيق', 'اغنيه', 'كتاب', 'كتاب']);
  assert.equal(calls[0].rest, 'q 562 1080p');
  assert.deepEqual(calls[0].args, ['q', '562', '1080p']);
  assert.equal(calls[1].rest, 's 562');
  assert.equal(calls[2].rest, 'pick 2');
  assert.equal(calls[3].rest, 'pick com.whatsapp');
  assert.equal(calls[4].rest, 'q kjQFbcafk8I 1');
  assert.equal(calls[5].rest, 'pick 1661');
  assert.equal(calls[6].rest, '1661 epub');
});

test('1.12.1: صوت nezuko (txt-to-voice) أولًا مع احتياط Google TTS — يصلح زر «اسمعها»', async () => {
  const { ProviderHub } = await import('../src/lib/providers.js');
  const bufRes = (buf, mime) => ({
    ok: true,
    status: 200,
    headers: { get: (h) => (h === 'content-type' ? mime : null) },
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  });
  const urls = [];
  const fake = async (url) => {
    urls.push(String(url));
    return bufRes(Buffer.from('MP3DATA'), 'audio/mpeg');
  };
  const def = (await import('../src/lib/providers.js')).defaultProvidersConfig();
  assert.deepEqual(def.tts, ['nezuko-tts', 'google-tts']);
  const hub = new ProviderHub({ enabled: true, tts: def.tts }, { fetchImpl: fake, env: {} });
  const out = await hub.tts('مرحبا بالجميع', { lang: 'ar' });
  assert.equal(out.provider, 'nezuko-tts');
  assert.equal(urls.length, 1);
  assert.ok(urls[0].startsWith('https://api.nezuko-wa.web.id/api/tools/txt-to-voice?text='));
  assert.ok(urls[0].includes('lang=ar'));

  // فشل nezuko → يرجع لـ Google TTS (المقسّم)
  const urls2 = [];
  const fake2 = async (url) => {
    urls2.push(String(url));
    if (String(url).includes('nezuko-wa.web.id')) throw new Error('down');
    assert.ok(String(url).includes('translate.google'));
    return bufRes(Buffer.from('MP3DATA'), 'audio/mpeg');
  };
  const hub2 = new ProviderHub({ enabled: true, tts: def.tts }, { fetchImpl: fake2, env: {} });
  const out2 = await hub2.tts('مرحبا', { lang: 'ar' });
  assert.equal(out2.provider, 'google-tts');
  assert.ok(urls2.some((u) => u.includes('txt-to-voice')));
  assert.ok(urls2.some((u) => u.includes('translate.google')));
});
