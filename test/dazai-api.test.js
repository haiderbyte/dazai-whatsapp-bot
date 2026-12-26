/**
 * ملف: test/dazai-api.test.js
 * اختبارات 1.10.7: عميل Dazai API (المفتاح/الترويسات/الأخطاء)، ربط أوامر
 *                البوت بنقاط API بطلب fetch وهمي، ورسالة المفتاح الناقص.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dazaiGet,
  dazaiApiKey,
  dazaiApiBase,
  hasDazaiKey,
  MISSING_KEY_MESSAGE,
  resetMissingKeyNotice,
  dazaiErrorText
} from '../src/lib/dazai-api.js';
import {
  parseAyahQuery,
  normalizeDob,
  parseCurrencyArgs,
  sendImageUrl
} from '../src/plugins/dazai-api.js';
import { buildRegistry } from '../src/commands/index.js';
import { validateConfig, redactConfig } from '../src/config.js';
import { buildFullMenu } from '../src/plugins/general.js';
import { runPlatformDownload } from '../src/plugins/downloads.js';

function jsonRes(obj, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => obj
  };
}

function makeCtx(overrides = {}) {
  const calls = [];
  const ctx = {
    cfg: {
      prefixes: ['.'],
      botName: 'دزاري',
      dazaiApiUrl: 'https://dazai-api.vercel.app',
      dazaiApiKey: 'test-key',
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

test('عميل Dazai API: المفتاح من DAZAI_API_KEY أولًا ثم dazaiApiKey', () => {
  assert.equal(dazaiApiKey({ dazaiApiKey: 'cfg' }, { DAZAI_API_KEY: ' env ' }), 'env');
  assert.equal(dazaiApiKey({ dazaiApiKey: 'cfg' }, {}), 'cfg');
  assert.equal(dazaiApiKey({}, {}), '');
  assert.equal(dazaiApiBase({}), 'https://dazai-api.vercel.app');
  assert.equal(dazaiApiBase({ dazaiApiUrl: 'https://x.test///' }), 'https://x.test');
  assert.equal(hasDazaiKey({ dazaiApiKey: 'k' }, {}), true);
  assert.equal(hasDazaiKey({}, {}), false);
});

test('dazaiGet: ترويسة x-api-key، ترميز الوسائط، واستخراج data', async () => {
  const urls = [];
  const res = await dazaiGet(
    '/api/weather',
    { city: 'صنعاء', empty: '', n: 2 },
    { cfg: { dazaiApiKey: 'k123' }, env: {}, fetchImpl: fakeFetch({ current: { tempC: 24 } }, urls) }
  );
  assert.equal(res.ok, true);
  assert.equal(res.data.current.tempC, 24);
  assert.equal(res.error, null);
  assert.equal(urls.length, 1);
  assert.ok(urls[0].url.startsWith('https://dazai-api.vercel.app/api/weather?'));
  assert.ok(urls[0].url.includes('city=%D8%B5%D9%86%D8%B9%D8%A7%D8%A1'));
  assert.ok(!urls[0].url.includes('empty='));
  assert.equal(urls[0].init.headers['x-api-key'], 'k123');
});

test('dazaiGet: مفتاح ناقص يرجع missing_key برسالة عربية واضحة', async () => {
  const res = await dazaiGet('/api/cat', {}, { cfg: {}, env: {}, fetchImpl: async () => jsonRes({}) });
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 'missing_key');
  assert.ok(res.error.message.includes('DAZAI_API_KEY'));
  assert.match(res.error.message, /ملف المفاتيح/);
  assert.equal(dazaiErrorText(res.error), MISSING_KEY_MESSAGE);
});

test('dazaiGet: خطأ API ورد غير صالح وانقطاع الشبكة', async () => {
  const apiErr = await dazaiGet(
    '/api/wiki',
    { q: 'x' },
    {
      cfg: { dazaiApiKey: 'k' },
      env: {},
      fetchImpl: async () => jsonRes({ ok: false, error: { code: 'not_found', message: 'ما لقينا صفحة' } }, 404)
    }
  );
  assert.equal(apiErr.ok, false);
  assert.equal(apiErr.error.code, 'not_found');
  assert.equal(apiErr.error.message, 'ما لقينا صفحة');

  const net = await dazaiGet(
    '/api/cat',
    {},
    {
      cfg: { dazaiApiKey: 'k' },
      env: {},
      fetchImpl: async () => {
        throw new Error('offline');
      }
    }
  );
  assert.equal(net.ok, false);
  assert.equal(net.error.code, 'network');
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

  const red = redactConfig(custom);
  assert.equal(red.dazaiApiKey, '••••');
});

test('تحليل المدخلات: آية، تاريخ ميلاد، عملات', () => {
  assert.equal(parseAyahQuery('2:255'), '2:255');
  assert.equal(parseAyahQuery('٢:٢٥٥'), '2:255');
  assert.equal(parseAyahQuery('البقرة 255'), '2:255');
  assert.equal(parseAyahQuery('اية الكرسي'), '2:255');
  assert.equal(parseAyahQuery('كلام غير صالح'), null);

  assert.equal(normalizeDob('2000-05-14'), '2000-05-14');
  assert.equal(normalizeDob('14/5/2000'), '2000-05-14');
  assert.equal(normalizeDob('2000-5-14'), '2000-05-14');
  assert.equal(normalizeDob('abc'), null);

  assert.deepEqual(parseCurrencyArgs(''), { amount: 1, from: 'USD', to: '' });
  assert.deepEqual(parseCurrencyArgs('eur'), { amount: 1, from: 'EUR', to: '' });
  assert.deepEqual(parseCurrencyArgs('100 usd yer'), { amount: 100, from: 'USD', to: 'YER' });
});

test('أوامر Dazai API الجديدة مسجّلة بأوصافها', () => {
  const reg = buildRegistry();
  const expected = {
    قران: 'quran',
    ايه: 'quran',
    عملات: 'currency',
    ذهب: 'goldPrice',
    كريبتو: 'crypto',
    سهم: 'crypto',
    اخبار: 'news',
    كتاب: 'books',
    معنى: 'dict',
    صوره_عشوائيه: 'randomImage',
    قطه: 'cat',
    كلب: 'dog',
    انمي: 'anime',
    ميم: 'meme',
    كيوار: 'qr',
    qr: 'qr',
    لون: 'color',
    عمر: 'age',
    ايرباي: 'ipinfo',
    ip: 'ipinfo',
    دومين: 'domain',
    هاش: 'hash',
    قصير: 'shorten'
  };
  for (const [name, id] of Object.entries(expected)) {
    const cmd = reg.findByName(name);
    assert.ok(cmd, `أمر مفقود: ${name}`);
    assert.equal(cmd.id, id, `أمر غير مطابق: ${name}`);
    assert.ok(cmd.description && cmd.description.length > 0, `وصف ناقص: ${id}`);
  }
  // أوامر قديمة أضيفت لها مرادفات/ربط
  assert.equal(reg.findByName('صلاه').id, 'prayer');
  assert.equal(reg.findByName('صلاة').id, 'prayer');
  assert.equal(reg.findByName('ويكي').id, 'wiki');
  assert.equal(reg.findByName('سؤال').id, 'joke');
  assert.equal(reg.findByName('تحميل').id, 'download');
  assert.ok(reg.list.length >= 141);
  const menu = buildFullMenu(reg, { isOwner: true, isGroup: true, isAdmin: true }).join('\n');
  assert.ok(menu.includes('.قران'));
  assert.ok(menu.includes('.كيوار'));
});

test('.قران و.ايه يطلبان الآية من /api/quran ويعرضان النص', async () => {
  const reg = buildRegistry();
  const urls = [];
  const { ctx, calls } = makeCtx({
    rest: 'البقرة 255',
    fetchImpl: fakeFetch(
      {
        reference: '2:255',
        text: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ',
        surah: { name: 'سورة البقرة' },
        edition: { englishName: 'Uthmani' }
      },
      urls
    )
  });
  await reg.findById('quran').run(ctx);
  assert.ok(urls[0].url.includes('/api/quran?ayah=2%3A255'));
  assert.equal(calls[0].type, 'panel');
  assert.ok(calls[0].lines.join('\n').includes('البقرة'));
});

test('.عملات يجلب الأسعار ويحوّل مبلغًا', async () => {
  const reg = buildRegistry();
  const urls = [];
  const { ctx, calls } = makeCtx({
    rest: '',
    fetchImpl: fakeFetch(
      { base: 'USD', rates: { YER: 250, SAR: 3.75, AED: 3.67, EUR: 0.92 } },
      urls
    )
  });
  await reg.findById('currency').run(ctx);
  assert.ok(urls[0].url.includes('/api/currency?from=USD'));
  assert.equal(calls[0].type, 'panel');
  assert.ok(calls[0].lines.some((l) => l.includes('YER: 250')));

  const conv = makeCtx({
    rest: '100 USD YER',
    fetchImpl: fakeFetch({ from: 'USD', to: 'YER', amount: 100, rate: 250, result: 25000 }, urls)
  });
  await reg.findById('currency').run(conv.ctx);
  assert.ok(urls[1].url.includes('from=USD'));
  assert.ok(urls[1].url.includes('to=YER'));
  assert.ok(urls[1].url.includes('amount=100'));
  assert.ok(conv.calls[0].lines.some((l) => l.includes('25,000') || l.includes('25000')));
});

test('.ذهب و.كريبتو يطلبان /api/gold و/api/crypto', async () => {
  const reg = buildRegistry();
  const urls = [];
  const goldCtx = makeCtx({
    args: ['فضه'],
    fetchImpl: fakeFetch({ symbol: 'XAG', currency: 'USD', pricePerOunce: 30, pricePerGram: 0.96 }, urls)
  });
  await reg.findById('goldPrice').run(goldCtx.ctx);
  assert.ok(urls[0].url.includes('/api/gold?symbol=XAG'));
  assert.equal(goldCtx.calls[0].type, 'panel');

  const cryptoCtx = makeCtx({
    args: ['btc', 'usd'],
    fetchImpl: fakeFetch({ coin: 'bitcoin', symbol: 'btc', vs: 'usd', price: 90000 }, urls)
  });
  await reg.findById('crypto').run(cryptoCtx.ctx);
  assert.ok(urls[1].url.includes('/api/crypto?coin=btc&vs=usd'));
  assert.ok(cryptoCtx.calls[0].lines.some((l) => l.includes('90000')));
});

test('.اخبار و.كتاب و.معنى يعرضون نتائج من API', async () => {
  const reg = buildRegistry();
  const urls = [];
  const newsCtx = makeCtx({
    rest: 'اليمن',
    fetchImpl: fakeFetch(
      { items: [{ title: 'خبر أول', source: { name: 'وكالة' } }, { title: 'خبر ثاني' }] },
      urls
    )
  });
  await reg.findById('news').run(newsCtx.ctx);
  assert.ok(urls[0].url.includes('/api/news?q='));
  assert.ok(urls[0].url.includes('lang=ar'));
  assert.ok(newsCtx.calls[0].lines[0].includes('خبر أول'));

  const booksCtx = makeCtx({
    rest: 'javascript',
    fetchImpl: fakeFetch(
      { items: [{ title: 'كتاب JS', authors: ['مؤلف'], firstPublishedYear: 2020 }] },
      urls
    )
  });
  await reg.findById('books').run(booksCtx.ctx);
  assert.ok(urls[1].url.includes('/api/books?q=javascript'));
  assert.ok(booksCtx.calls[0].lines[0].includes('كتاب JS'));

  const dictCtx = makeCtx({
    args: ['hello'],
    rest: 'hello',
    fetchImpl: fakeFetch(
      { word: 'hello', phonetic: '/həˈloʊ/', meanings: [{ partOfSpeech: 'noun', definitions: [{ definition: 'تحية' }] }] },
      urls
    )
  });
  await reg.findById('dict').run(dictCtx.ctx);
  assert.ok(urls[2].url.includes('/api/dict?word=hello'));
  assert.ok(dictCtx.calls[0].lines.join('\n').includes('تحية'));
});

test('.قطه و.كلب و.انمي و.ميم و.صوره عشوائية ترسل الصورة كرابط', async () => {
  const reg = buildRegistry();
  const urls = [];
  const catCtx = makeCtx({
    fetchImpl: fakeFetch({ url: 'https://img.test/cat.jpg', breeds: [{ name: 'Persian' }] }, urls)
  });
  await reg.findById('cat').run(catCtx.ctx);
  assert.ok(urls[0].url.includes('/api/cat'));
  assert.equal(catCtx.calls[0].type, 'send');
  assert.deepEqual(catCtx.calls[0].content.image, { url: 'https://img.test/cat.jpg' });
  assert.ok(catCtx.calls[0].content.caption.includes('قطة'));

  const dogCtx = makeCtx({
    fetchImpl: fakeFetch({ url: 'https://img.test/dog.jpg', breed: 'husky' }, urls)
  });
  await reg.findById('dog').run(dogCtx.ctx);
  assert.ok(urls[1].url.includes('/api/dog'));
  assert.equal(dogCtx.calls[0].content.image.url, 'https://img.test/dog.jpg');

  const animeCtx = makeCtx({
    args: ['waifu'],
    fetchImpl: fakeFetch({ url: 'https://img.test/anime.png', artist: 'a' }, urls)
  });
  await reg.findById('anime').run(animeCtx.ctx);
  assert.ok(urls[2].url.includes('/api/img/anime?type=waifu'));

  const memeCtx = makeCtx({
    fetchImpl: fakeFetch({ url: 'https://img.test/meme.jpg', title: 'ميم حلو' }, urls)
  });
  await reg.findById('meme').run(memeCtx.ctx);
  assert.ok(urls[3].url.includes('/api/meme'));
  assert.ok(memeCtx.calls[0].content.caption.includes('ميم حلو'));

  // .صوره بلا اسم = صورة عشوائية
  const imageCmd = buildRegistry().findByName('صوره');
  const randomCtx = makeCtx({
    rest: '',
    fetchImpl: fakeFetch({ url: 'https://img.test/random.jpg' }, urls)
  });
  await imageCmd.run(randomCtx.ctx);
  assert.ok(urls[4].url.includes('/api/img/random'));
  assert.equal(randomCtx.calls[0].content.image.url, 'https://img.test/random.jpg');
});

test('.كيوار يرسل صورة QR من الرابط الراجع', async () => {
  const reg = buildRegistry();
  const urls = [];
  const { ctx, calls } = makeCtx({
    rest: 'مرحبا',
    fetchImpl: fakeFetch({ url: 'https://api.qrserver.com/v1/create-qr-code/?data=x', text: 'مرحبا' }, urls)
  });
  await reg.findById('qr').run(ctx);
  assert.ok(urls[0].url.includes('/api/qr?text='));
  assert.equal(calls[0].type, 'send');
  assert.deepEqual(calls[0].content.image, { url: 'https://api.qrserver.com/v1/create-qr-code/?data=x' });
});

test('.لون و.عمر و.ايرباي و.دومين و.هاش و.قصير', async () => {
  const reg = buildRegistry();
  const urls = [];
  const fake = fakeFetch({}, urls);
  // نستبدل الرد بحسب المسار
  const router = async (url, init) => {
    urls.push({ url, init });
    if (url.includes('/api/color')) {
      return jsonRes({ ok: true, data: { hex: '#7c5cff', rgb: { r: 124, g: 92, b: 255 }, hsl: { h: 252, s: 100, l: 68 }, textColor: '#ffffff' } });
    }
    if (url.includes('/api/age')) {
      return jsonRes({ ok: true, data: { dob: '2000-05-14', years: 26, months: 7, days: 12, totalDays: 9722, bornWeekday: 'الأحد', daysUntilNextBirthday: 140 } });
    }
    if (url.includes('/api/ipinfo')) {
      return jsonRes({ ok: true, data: { ip: '8.8.8.8', country: 'United States', city: 'Mountain View', connection: { isp: 'Google' }, timezone: { id: 'America/Los_Angeles' } } });
    }
    if (url.includes('/api/domain')) {
      return jsonRes({ ok: true, data: { domain: 'EXAMPLE.COM', registrar: 'Reg', registeredAt: '2020-01-01T00:00:00Z', expiresAt: '2027-01-01T00:00:00Z', nameservers: ['ns1.test'] } });
    }
    if (url.includes('/api/hash')) {
      return jsonRes({ ok: true, data: { algo: 'md5', hex: 'abc123', base64: 'q8Ej' } });
    }
    if (url.includes('/api/shorten')) {
      return jsonRes({ ok: true, data: { shortUrl: 'https://is.gd/abc', original: 'https://example.com/very/long', provider: 'is.gd' } });
    }
    return fake(url, init);
  };

  const colorCtx = makeCtx({ args: ['7c5cff'], fetchImpl: router });
  await reg.findById('color').run(colorCtx.ctx);
  assert.ok(urls[0].url.includes('/api/color?hex=7c5cff'));
  assert.ok(colorCtx.calls[0].lines.join('\n').includes('#7c5cff'));

  const ageCtx = makeCtx({ rest: '2000-05-14', fetchImpl: router });
  await reg.findById('age').run(ageCtx.ctx);
  assert.ok(urls[1].url.includes('/api/age?dob=2000-05-14'));
  assert.ok(ageCtx.calls[0].lines.join('\n').includes('26'));

  const ipCtx = makeCtx({ rest: '8.8.8.8', fetchImpl: router });
  await reg.findById('ipinfo').run(ipCtx.ctx);
  assert.ok(urls[2].url.includes('/api/ipinfo?ip=8.8.8.8'));
  assert.ok(ipCtx.calls[0].lines.join('\n').includes('Google'));

  const domainCtx = makeCtx({ rest: 'https://www.example.com/path', fetchImpl: router });
  await reg.findById('domain').run(domainCtx.ctx);
  assert.ok(urls[3].url.includes('/api/domain?name=example.com'));
  assert.ok(domainCtx.calls[0].lines.join('\n').includes('Reg'));

  const hashCtx = makeCtx({ rest: 'md5 مرحبا', args: ['md5', 'مرحبا'], fetchImpl: router });
  await reg.findById('hash').run(hashCtx.ctx);
  assert.ok(urls[4].url.includes('/api/hash?'));
  assert.ok(urls[4].url.includes('algo=md5'));
  assert.ok(hashCtx.calls[0].lines.join('\n').includes('abc123'));

  const shortCtx = makeCtx({ rest: 'https://example.com/very/long', fetchImpl: router });
  await reg.findById('shorten').run(shortCtx.ctx);
  assert.ok(urls[5].url.includes('/api/shorten?url='));
  assert.ok(shortCtx.calls[0].lines.join('\n').includes('https://is.gd/abc'));
});

test('ربط الأوامر القديمة: .اذان .طقس .ترجمه .بحث .نكته .اقتباس .تيك', async () => {
  const reg = buildRegistry();
  const urls = [];
  const router = async (url, init) => {
    urls.push({ url, init });
    if (url.includes('/api/prayer')) {
      return jsonRes({
        ok: true,
        data: {
          timings: { fajr: '04:35', sunrise: '05:52', dhuhr: '12:03', asr: '15:15', maghrib: '18:12', isha: '19:24' },
          date: { readable: '17 رجب 1448' }
        }
      });
    }
    if (url.includes('/api/weather')) {
      return jsonRes({
        ok: true,
        data: {
          location: { city: 'صنعاء' },
          current: { tempC: 24, feelsLikeC: 25, description: 'صافٍ', humidity: 30, windKmph: 12 },
          forecast: [{ minC: 12, maxC: 26, description: 'مشمس' }]
        }
      });
    }
    if (url.includes('/api/translate')) {
      return jsonRes({ ok: true, data: { translatedText: 'Hello', from: 'ar', to: 'en' } });
    }
    if (url.includes('/api/wiki')) {
      return jsonRes({ ok: true, data: { title: 'صنعاء', extract: 'صنعاء عاصمة اليمن', url: 'https://ar.wikipedia.org/wiki/صنعاء' } });
    }
    if (url.includes('/api/joke')) {
      return jsonRes({ ok: true, data: { setup: 'Setup', punchline: 'Punchline' } });
    }
    if (url.includes('/api/quote')) {
      return jsonRes({ ok: true, data: { text: 'Quote text', author: 'Author' } });
    }
    if (url.includes('/api/dl/tiktok')) {
      return jsonRes({ ok: true, data: { video: 'https://cdn.test/video.mp4', title: 'فيديو' } });
    }
    return jsonRes({ ok: false, error: { code: 'not_found', message: 'x' } }, 404);
  };

  const prayerCtx = makeCtx({ rest: 'صنعاء، اليمن', fetchImpl: router });
  await reg.findById('prayer').run(prayerCtx.ctx);
  assert.ok(urls[0].url.includes('/api/prayer?city='));
  assert.ok(prayerCtx.calls[0].lines.join('\n').includes('4:35 ص'));

  const weatherCtx = makeCtx({ rest: 'صنعاء', fetchImpl: router });
  await reg.findById('weather').run(weatherCtx.ctx);
  assert.ok(urls[1].url.includes('/api/weather?city='));
  assert.ok(weatherCtx.calls[0].lines.join('\n').includes('24'));

  const trCtx = makeCtx({
    rest: 'مرحبا',
    args: ['مرحبا'],
    fetchImpl: router,
    ai: { enabled: false },
    cfg: { prefixes: ['.'], dazaiApiKey: 'test-key', limits: { maxMessageLength: 3500 } }
  });
  await reg.findById('translate').run(trCtx.ctx);
  assert.ok(urls[2].url.includes('/api/translate?text='));
  assert.ok(urls[2].url.includes('to=en'));
  assert.ok(trCtx.calls[0].lines.join('\n').includes('Hello'));

  const wikiCtx = makeCtx({
    rest: 'صنعاء',
    args: ['صنعاء'],
    fetchImpl: router,
    ai: { wikiSearch: async () => ({ extract: 'قديم', url: 'u' }) }
  });
  await reg.findById('wiki').run(wikiCtx.ctx);
  assert.ok(urls[3].url.includes('/api/wiki?q='));
  assert.ok(wikiCtx.calls[0].lines.join('\n').includes('عاصمة اليمن'));

  const jokeCtx = makeCtx({ fetchImpl: router });
  await reg.findById('joke').run(jokeCtx.ctx);
  assert.ok(urls[4].url.includes('/api/joke'));
  assert.ok(jokeCtx.calls[0].spec.body.includes('Punchline'));

  const quoteCtx = makeCtx({ fetchImpl: router });
  await reg.findById('quote').run(quoteCtx.ctx);
  assert.ok(urls[5].url.includes('/api/quote'));
  assert.ok(quoteCtx.calls[0].lines.join('\n').includes('Quote text'));

  const tiktokCtx = makeCtx({
    rest: 'https://vt.tiktok.com/xyz',
    args: ['https://vt.tiktok.com/xyz'],
    fetchImpl: router
  });
  await reg.findById('tiktok').run(tiktokCtx.ctx);
  assert.ok(urls[6].url.includes('/api/dl/tiktok?url='));
  assert.equal(tiktokCtx.calls[0].type, 'send');
  assert.deepEqual(tiktokCtx.calls[0].content.video, { url: 'https://cdn.test/video.mp4' });
});

test('المفتاح الناقص: أوامر API الجديدة ترد برسالة واضحة، والقديمة ترجع لسلوكها', async () => {
  resetMissingKeyNotice();
  const reg = buildRegistry();
  const cfgNoKey = { prefixes: ['.'], botName: 'دزاري', limits: { maxMessageLength: 3500 } };

  // أمر جديد بلا بديل: رسالة المفتاح الناقص
  const catCtx = makeCtx({ cfg: cfgNoKey, isOwner: true });
  await reg.findById('cat').run(catCtx.ctx);
  assert.equal(catCtx.calls.length, 1);
  assert.equal(catCtx.calls[0].type, 'text');
  assert.ok(catCtx.calls[0].text.includes('DAZAI_API_KEY'));

  // .صوره بلا اسم = أمر API جديد
  const imgCtx = makeCtx({ cfg: cfgNoKey, rest: '', isOwner: true });
  await buildRegistry().findByName('صوره').run(imgCtx.ctx);
  assert.ok(imgCtx.calls[0].text.includes('DAZAI_API_KEY'));

  // .نكته لها بديل محلي: تنبيه للمالك ثم النكتة المحلية
  resetMissingKeyNotice();
  const jokeCtx = makeCtx({ cfg: cfgNoKey, isOwner: true });
  await reg.findById('joke').run(jokeCtx.ctx);
  assert.equal(jokeCtx.calls[0].type, 'text');
  assert.ok(jokeCtx.calls[0].text.includes('DAZAI_API_KEY'));
  assert.equal(jokeCtx.calls[1].type, 'buttons');

  // .تيك بلا مفتاح: مرّ للسلوك القديم (Stellar) وأنتج رسالة واضحة
  resetMissingKeyNotice();
  const tkCtx = makeCtx({
    cfg: cfgNoKey,
    rest: 'https://vt.tiktok.com/xyz',
    args: ['https://vt.tiktok.com/xyz'],
    isOwner: true,
    ai: { providers: null }
  });
  await runPlatformDownload(tkCtx.ctx, 'https://vt.tiktok.com/xyz', { platformHint: 'tiktok' });
  assert.ok(tkCtx.calls[0].text.includes('DAZAI_API_KEY'));
  assert.ok(tkCtx.calls.some((c) => c.type === 'text' && c.text.includes('خدمة التحميل غير متاحة')));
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
