/**
 * ملف: test/dazai-api.test.js
 * اختبارات 1.10.8: عميل Dazai API يعمل بلا مفتاح (والمفتاح اختياري لرفع الحد)،
 *                ربط أوامر البوت بنقاط API بطلب fetch وهمي، والتحميل بلا مفاتيح.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dazaiGet,
  dazaiApiKey,
  dazaiApiBase,
  hasDazaiKey,
  dazaiErrorText
} from '../src/lib/dazai-api.js';
import {
  parseAyahQuery,
  normalizeDob,
  parseCurrencyArgs,
  sendImageUrl
} from '../src/plugins/dazai-api.js';
import {
  detectPlatform,
  youtubeId,
  pinterestPinId,
  runPlatformDownload
} from '../src/plugins/downloads.js';
import { buildRegistry } from '../src/commands/index.js';
import { validateConfig, redactConfig } from '../src/config.js';
import { buildFullMenu } from '../src/plugins/general.js';

function jsonRes(obj, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => obj,
    text: async () => JSON.stringify(obj)
  };
}

function makeCtx(overrides = {}) {
  const calls = [];
  const ctx = {
    cfg: {
      prefixes: ['.'],
      botName: 'دزاري',
      dazaiApiUrl: 'https://dazai-api.vercel.app',
      limits: { maxMessageLength: 3500 }
    },
    env: {},
    jid: 'chat@s.whatsapp.net',
    sender: 'owner@s.whatsapp.net',
    isOwner: true,
    msg: { key: { id: 'm1' } },
    args: [],
    rest: '',
    reply: async (text, opts) => {
      calls.push({ type: 'text', text, opts });
    },
    panel: async (title, lines, opts) => {
      calls.push({ type: 'panel', title, lines, opts });
      return { title, lines };
    },
    replyButtons: async (spec) => {
      calls.push({ type: 'buttons', spec });
      return spec;
    },
    outbound: {
      send: async (jid, content, opts) => {
        calls.push({ type: 'send', jid, content, opts });
      },
      typing: async () => {}
    },
    logger: { warn: () => {}, debug: () => {} },
    ...overrides
  };
  return { ctx, calls };
}

function fakeFetch(data, urls = [], status = 200) {
  return async (url, init) => {
    urls.push({ url, init });
    return jsonRes({ ok: status >= 200 && status < 300, data }, status);
  };
}

test('عميل Dazai API: المفتاح اختياري ويُرسل فقط إن وُجد', () => {
  assert.equal(dazaiApiKey({ dazaiApiKey: 'cfg' }, { DAZAI_API_KEY: ' env ' }), 'env');
  assert.equal(dazaiApiKey({ dazaiApiKey: 'cfg' }, {}), 'cfg');
  assert.equal(dazaiApiKey({}, {}), '');
  assert.equal(dazaiApiBase({}), 'https://dazai-api.vercel.app');
  assert.equal(dazaiApiBase({ dazaiApiUrl: 'https://x.test///' }), 'https://x.test');
  assert.equal(hasDazaiKey({}, {}), true);
});

test('dazaiGet: بلا مفتاح يعمل ولا يرسل x-api-key', async () => {
  const urls = [];
  const res = await dazaiGet(
    '/api/weather',
    { city: 'صنعاء', empty: '', n: 2 },
    { cfg: {}, env: {}, fetchImpl: fakeFetch({ current: { tempC: 24 } }, urls) }
  );
  assert.equal(res.ok, true);
  assert.equal(res.data.current.tempC, 24);
  assert.equal(urls.length, 1);
  assert.ok(urls[0].url.startsWith('https://dazai-api.vercel.app/api/weather?'));
  assert.ok(urls[0].url.includes('city=%D8%B5%D9%86%D8%B9%D8%A7%D8%A1'));
  assert.ok(!urls[0].url.includes('empty='));
  assert.equal(urls[0].init.headers['x-api-key'], undefined);
});

test('dazaiGet: مع مفتاح يرسل x-api-key', async () => {
  const urls = [];
  await dazaiGet('/api/me', {}, { cfg: { dazaiApiKey: 'k123' }, env: {}, fetchImpl: fakeFetch({}, urls) });
  assert.equal(urls[0].init.headers['x-api-key'], 'k123');
});

test('dazaiGet: خطأ API وانقطاع الشبكة والمهلة', async () => {
  const apiErr = await dazaiGet(
    '/api/wiki',
    { q: 'x' },
    {
      cfg: {},
      env: {},
      fetchImpl: async () => jsonRes({ ok: false, error: { code: 'not_found', message: 'ما لقينا صفحة' } }, 404)
    }
  );
  assert.equal(apiErr.ok, false);
  assert.equal(apiErr.error.code, 'not_found');
  assert.equal(apiErr.error.message, 'ما لقينا صفحة');

  const net = await dazaiGet('/api/cat', {}, {
    cfg: {},
    env: {},
    fetchImpl: async () => {
      throw new Error('offline');
    }
  });
  assert.equal(net.ok, false);
  assert.equal(net.error.code, 'network');

  const to = await dazaiGet('/api/timeout', {}, {
    cfg: {},
    env: {},
    fetchImpl: async () => {
      const err = new Error('t');
      err.name = 'TimeoutError';
      throw err;
    }
  });
  assert.equal(to.error.code, 'timeout');
  assert.ok(dazaiErrorText(net.error).length > 5);
});

test('الإعداد: رابط ومفتاح Dazai API، وإخفاء المفتاح في العرض', () => {
  const def = validateConfig({ ai: { baseUrl: 'https://example.com' } });
  assert.equal(def.dazaiApiUrl, 'https://dazai-api.vercel.app');
  assert.equal(def.dazaiApiKey, '');

  const custom = validateConfig({
    ai: { baseUrl: 'https://example.com' },
    dazaiApiUrl: 'http://unsafe.test',
    dazaiApiKey: '  secret-key  '
  });
  assert.equal(custom.dazaiApiUrl, 'https://dazai-api.vercel.app');
  assert.equal(custom.dazaiApiKey, 'secret-key');
  assert.equal(redactConfig(custom).dazaiApiKey, '••••');
});

test('تحليل المدخلات: آية، تاريخ ميلاد، عملات', () => {
  assert.equal(parseAyahQuery('2:255'), '2:255');
  assert.equal(parseAyahQuery('٢:٢٥٥'), '2:255');
  assert.equal(parseAyahQuery('البقرة 255'), '2:255');
  assert.equal(parseAyahQuery('اية الكرسي'), '2:255');
  assert.equal(parseAyahQuery('كلام غير صالح'), null);
  assert.equal(normalizeDob('2000-05-14'), '2000-05-14');
  assert.equal(normalizeDob('14/5/2000'), '2000-05-14');
  assert.equal(normalizeDob('abc'), null);
  assert.deepEqual(parseCurrencyArgs(''), { amount: 1, from: 'USD', to: '' });
  assert.deepEqual(parseCurrencyArgs('100 usd yer'), { amount: 100, from: 'USD', to: 'YER' });
});

test('الأوامر الجديدة وأوامر التحميل مسجّلة', () => {
  const reg = buildRegistry();
  assert.equal(reg.findByName('قران').id, 'quran');
  assert.equal(reg.findByName('كيوار').id, 'qr');
  assert.equal(reg.findByName('تيك').id, 'tiktok');
  assert.equal(reg.findByName('انستا').id, 'instagram');
  assert.equal(reg.findByName('بينترست').id, 'pinterest');
  assert.equal(reg.findByName('يوتيوب').id, 'youtube');
  assert.equal(reg.findByName('تحميل').id, 'download');
  assert.ok(reg.list.length >= 142);
  const menu = buildFullMenu(reg, { isOwner: true, isGroup: true, isAdmin: true }).join('\n');
  assert.ok(menu.includes('.قران'));
  assert.ok(menu.includes('.يوتيوب'));
  assert.equal(detectPlatform('https://youtu.be/x'), 'youtube');
  assert.equal(detectPlatform('https://www.tiktok.com/@a/video/1'), 'tiktok');
  assert.equal(detectPlatform('https://www.instagram.com/reel/abc/'), 'instagram');
  assert.equal(detectPlatform('https://pin.it/abc'), 'pinterest');
  assert.equal(detectPlatform('https://example.com/x'), null);
  assert.equal(youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeId('https://example.com'), null);
  assert.equal(pinterestPinId('https://www.pinterest.com/pin/123456/'), '123456');
});

test('.قران و.عملات و.كيوار تعمل بلا أي مفتاح', async () => {
  const reg = buildRegistry();
  const urls = [];
  const quranCtx = makeCtx({
    rest: 'البقرة 255',
    fetchImpl: fakeFetch(
      { reference: '2:255', text: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ', surah: { name: 'سورة البقرة' } },
      urls
    )
  });
  await reg.findById('quran').run(quranCtx.ctx);
  assert.ok(urls[0].url.includes('/api/quran?ayah=2%3A255'));
  assert.equal(urls[0].init.headers['x-api-key'], undefined);
  assert.equal(quranCtx.calls[0].type, 'panel');

  const curCtx = makeCtx({
    rest: '100 USD YER',
    fetchImpl: fakeFetch({ from: 'USD', to: 'YER', amount: 100, rate: 250, result: 25000 }, urls)
  });
  await reg.findById('currency').run(curCtx.ctx);
  assert.ok(urls[1].url.includes('/api/currency?'));
  assert.ok(curCtx.calls[0].lines.join('\n').includes('25000'));

  const qrCtx = makeCtx({
    rest: 'مرحبا',
    fetchImpl: fakeFetch({ url: 'https://api.qrserver.com/x.png', text: 'مرحبا' }, urls)
  });
  await reg.findById('qr').run(qrCtx.ctx);
  assert.ok(urls[2].url.includes('/api/qr?text='));
  assert.equal(qrCtx.calls[0].type, 'send');
});

test('.نكته و.اقتباس: Dazai API أولًا ثم البديل المحلي عند الفشل', async () => {
  const reg = buildRegistry();
  const urls = [];
  const jokeCtx = makeCtx({
    fetchImpl: fakeFetch({ setup: 'Setup', punchline: 'Punchline' }, urls)
  });
  await reg.findById('joke').run(jokeCtx.ctx);
  assert.ok(urls[0].url.includes('/api/joke'));
  assert.ok(jokeCtx.calls[0].spec.body.includes('Punchline'));

  const failCtx = makeCtx({
    fetchImpl: async () => jsonRes({ ok: false, error: { code: 'network', message: 'تعذّر الاتصال' } }, 500)
  });
  await reg.findById('quote').run(failCtx.ctx);
  assert.equal(failCtx.calls[0].type, 'panel');
  assert.ok(failCtx.calls[0].opts.footer.includes('دفتر'));
});

test('التحميل بلا مفاتيح: إنستغرام وبينترست ويوتيوب وتيك توك', async () => {
  const insta = makeCtx({
    fetchImpl: async () => jsonRes({ ok: true, data: [{ url: 'https://cdn.test/ig.jpg' }] })
  });
  await runPlatformDownload(insta.ctx, 'https://www.instagram.com/p/abc/', { platformHint: 'instagram' });
  assert.equal(insta.calls[0].type, 'send');
  assert.deepEqual(insta.calls[0].content.image, { url: 'https://cdn.test/ig.jpg' });

  const pin = makeCtx({
    fetchImpl: async (url) => {
      if (String(url).includes('resource/PinResource/get')) {
        return jsonRes({
          resource_response: { data: { title: 'pin', images: { orig: { url: 'https://cdn.test/pin.jpg' } } } }
        });
      }
      return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({}) };
    }
  });
  await runPlatformDownload(pin.ctx, 'https://www.pinterest.com/pin/123456888/', { platformHint: 'pinterest' });
  assert.equal(pin.calls[0].type, 'send');
  assert.deepEqual(pin.calls[0].content.image, { url: 'https://cdn.test/pin.jpg' });

  const yt = makeCtx({
    fetchImpl: async (url) => {
      if (String(url).includes('download.php')) {
        return jsonRes({ success: true, id: 'abc', title: 'فيديو' });
      }
      return jsonRes({ success: true, progress: 1000, download_url: 'https://cdn.test/yt.mp4' });
    }
  });
  await runPlatformDownload(yt.ctx, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', { platformHint: 'youtube' });
  assert.equal(yt.calls[0].type, 'send');
  assert.deepEqual(yt.calls[0].content.video, { url: 'https://cdn.test/yt.mp4' });

  const tk = makeCtx({
    fetchImpl: async (url) => {
      if (String(url).includes('/api/dl/tiktok')) {
        return jsonRes({ ok: false, error: { code: 'network', message: 'x' } }, 500);
      }
      return jsonRes({ code: 0, data: { play: 'https://cdn.test/tk.mp4', title: 'tk' } });
    }
  });
  await runPlatformDownload(tk.ctx, 'https://vt.tiktok.com/xyz', { platformHint: 'tiktok' });
  assert.equal(tk.calls[0].type, 'send');
  assert.deepEqual(tk.calls[0].content.video, { url: 'https://cdn.test/tk.mp4' });
});

test('sendImageUrl يرسل الصورة بالرابط ويرجع النص لو فشل', async () => {
  const sent = [];
  const ctx = {
    jid: 'c@s.whatsapp.net',
    msg: { key: { id: '1' } },
    outbound: { send: async (jid, content) => sent.push({ jid, content }) }
  };
  const ok = await sendImageUrl(ctx, 'https://img.test/a.jpg', 'تعليق');
  assert.equal(ok, true);
  assert.deepEqual(sent[0].content.image, { url: 'https://img.test/a.jpg' });
  assert.equal(sent[0].content.caption, 'تعليق');

  const replies = [];
  const failCtx = {
    jid: 'c@s.whatsapp.net',
    msg: { key: { id: '1' } },
    reply: async (t) => replies.push(t),
    outbound: {
      send: async () => {
        throw new Error('boom');
      }
    }
  };
  const ok2 = await sendImageUrl(failCtx, 'https://img.test/b.jpg', 'x');
  assert.equal(ok2, false);
  assert.ok(replies[0].includes('https://img.test/b.jpg'));
});
