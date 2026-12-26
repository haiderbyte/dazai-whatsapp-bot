/**
 * ملف: test/image-search.test.js
 * اختبارات 1.10.10: أمر «.صور <كلمة>» (بحث الصور عبر Dazai API) —
 *                  التسجيل والأسماء، إرسال أول صورة مع التعليق،
 *                  قائمة النتائج الباقية، وحالات الخطأ وعدم وجود نتائج.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import { parseImageQuery, runImageSearch } from '../src/plugins/image-search.js';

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

function fakeSearch(images, urls = [], status = 200) {
  return async (url, init) => {
    urls.push({ url, init });
    return jsonRes({ ok: status >= 200 && status < 300, data: { query: 'cat', count: images.length, images } }, status);
  };
}

const THREE = [
  {
    title: 'Tabby cat',
    url: 'https://thumb.wikimedia.org/cat.jpg',
    pageUrl: 'https://commons.wikimedia.org/wiki/File:Tabby_cat.jpg',
    source: 'commons.wikimedia.org'
  },
  {
    title: 'Sleeping cat',
    url: 'https://thumb.wikimedia.org/sleep.png',
    pageUrl: 'https://commons.wikimedia.org/wiki/File:Sleeping_cat.png',
    source: 'commons.wikimedia.org'
  },
  {
    title: 'Cat with lizard',
    url: 'https://thumb.wikimedia.org/lizard.jpg',
    pageUrl: 'https://commons.wikimedia.org/wiki/File:Cat_lizard.jpg',
    source: 'commons.wikimedia.org'
  }
];

test('أمر .صور مسجل و«صور» للبحث و«صوري» للصور المحفوظة', () => {
  const reg = buildRegistry();
  assert.equal(reg.findByName('صور').id, 'imageSearch');
  assert.equal(reg.findByName('صوري').id, 'images');
  assert.equal(reg.findByName('صورة').id, 'image');
  assert.equal(reg.findById('imageSearch').category, 'stickers');
  assert.equal(reg.resolveCommandText('صور قطة').command.id, 'imageSearch');
  assert.equal(reg.resolveCommandText('صور قطة').rest, 'قطة');
  assert.equal(reg.resolveCommandText('صوري').command.id, 'images');
});

test('.صور يرسل أول صورة مع تعليق عربي ثم قائمة بالباقي', async () => {
  const urls = [];
  const { ctx, calls } = makeCtx({
    rest: 'قطة',
    fetchImpl: fakeSearch(THREE, urls)
  });
  await runImageSearch(ctx);
  assert.equal(urls.length, 1);
  assert.ok(urls[0].url.includes('/api/img/search?'));
  assert.ok(urls[0].url.includes('q=%D9%82%D8%B7%D8%A9'));
  assert.ok(urls[0].url.includes('n=5'));
  const send = calls.find((c) => c.type === 'send');
  assert.ok(send, 'لم تُرسل الصورة الأولى');
  assert.equal(send.content.image.url, 'https://thumb.wikimedia.org/cat.jpg');
  assert.ok(send.content.caption.includes('قطة'));
  assert.ok(send.content.caption.includes('Tabby cat'));
  const panel = calls.find((c) => c.type === 'panel');
  assert.ok(panel, 'لم تُرسل قائمة النتائج الباقية');
  assert.ok(panel.lines.some((l) => l.includes('Sleeping cat')));
  assert.ok(panel.lines.some((l) => l.includes('Cat with lizard')));
  assert.ok(panel.lines.some((l) => l.includes('https://commons.wikimedia.org/wiki/File:Sleeping_cat.png')));
  assert.equal(panel.opts.buttons[0].id, 'cmd:menu');
});

test('.صور بصورة واحدة يرسل الصورة فقط بلا قائمة إضافية', async () => {
  const { ctx, calls } = makeCtx({
    rest: 'cat',
    fetchImpl: fakeSearch([THREE[0]])
  });
  await runImageSearch(ctx);
  assert.equal(calls.filter((c) => c.type === 'send').length, 1);
  assert.equal(calls.filter((c) => c.type === 'panel').length, 0);
});

test('.صور بلا كلمة يعطي رسالة الاستخدام', async () => {
  const { ctx, calls } = makeCtx({ rest: '   ' });
  await runImageSearch(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'text');
  assert.ok(calls[0].text.includes('.صور'));
});

test('.صور بلا نتائج يرجع رسالة واضحة', async () => {
  const { ctx, calls } = makeCtx({
    rest: 'zzzzzz',
    fetchImpl: fakeSearch([])
  });
  await runImageSearch(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'panel');
  assert.ok(calls[0].lines.some((l) => l.includes('zzzzzz')));
});

test('.صور عند خطأ API أو فشل الشبكة يرد بخطأ عربي', async () => {
  const { ctx, calls } = makeCtx({
    rest: 'cat',
    fetchImpl: async () => {
      const err = new Error('offline');
      err.name = 'Error';
      throw err;
    }
  });
  await runImageSearch(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'text');
  assert.ok(calls[0].text.length > 0);

  const apiErr = makeCtx({
    rest: 'cat',
    fetchImpl: async () => jsonRes({ ok: false, error: { code: 'rate_limited', message: 'الخدمة وصلت حدّها اليومي المؤقت. جرّب بعد شوي.' } }, 429)
  });
  await runImageSearch(apiErr.ctx);
  assert.equal(apiErr.calls[0].type, 'text');
  assert.ok(apiErr.calls[0].text.includes('حدّها'));
});

test('parseImageQuery ينظف الفراغات ويحد الطول', () => {
  assert.equal(parseImageQuery('  قطة   جميلة '), 'قطة جميلة');
  assert.equal(parseImageQuery(null), '');
  assert.equal(parseImageQuery('a'.repeat(300)).length, 120);
});
