/**
 * اختبارات 1.13.4: إصلاح «.بين» (بينترست):
 *  - parsePinterestHtml يستخرج og:video/og:image وروابط mp4 وoriginals من HTML الصفحة.
 *  - fetchPinterestHtml يتابع روابط pin.it المختصرة ويعيد المحاولة على رابط البين الرسمي.
 *  - fetchPinterestMediaItems يجرّب nezuko ثم صفحة البين ثم Pinterest resource API ثم fare.ink.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePinterestHtml, fetchPinterestHtml } from '../src/plugins/downloads.js';
import { fetchPinterestMediaItems } from '../src/plugins/yuki-11026.js';

const IMG = 'https://i.pinimg.com/736x/aa/bb/cc.jpg';
const ORIG = 'https://i.pinimg.com/originals/aa/bb/dd.jpg';
const VID = 'https://v1.pinimg.com/videos/iht/720p/abc.mp4';

test('1.13.4: parsePinterestHtml يستخرج og:video وog:image مع فك الرموز', () => {
  const html = `<!doctype html><html><head>
    <title>Pinterest</title>
    <meta property="og:title" content="قهوة الصباح &amp; شمس"/>
    <meta property="og:video" content="${VID}"/>
    <meta property="og:image" content="${IMG}"/>
  </head><body></body></html>`;
  const items = parsePinterestHtml(html);
  assert.equal(items.length, 2);
  assert.equal(items[0].type, 'video');
  assert.equal(items[0].url, VID);
  assert.equal(items[0].title, 'قهوة الصباح & شمس');
  assert.equal(items[1].type, 'image');
  assert.equal(items[1].url, IMG);
});

test('1.13.4: parsePinterestHtml يستخرج الفيديو من JSON الصفحة (video_list) وصور originals', () => {
  const html = `<script>window.__INITIAL={ "videos": { "video_list": { "V_720P": { "url": "https:\\/\\/v1.pinimg.com\\/videos\\/iht\\/720p\\/xyz.mp4" } } }, "images": { "orig": { "url": "https:\\/\\/i.pinimg.com\\/originals\\/aa\\/bb\\/dd.jpg" } } }</script>`;
  const items = parsePinterestHtml(html);
  const urls = items.map((it) => it.url);
  assert.ok(urls.includes('https://v1.pinimg.com/videos/iht/720p/xyz.mp4'), urls.join(','));
  assert.ok(urls.includes(ORIG), urls.join(','));
  assert.equal(items.find((it) => it.url.endsWith('xyz.mp4')).type, 'video');
  assert.equal(items.find((it) => it.url === ORIG).type, 'image');
});

test('1.13.4: parsePinterestHtml يتجاهل روابط الصفحات وm3u8 ويعيد [] عند عدم وجود وسائط', () => {
  const html = `<meta property="og:url" content="https://www.pinterest.com/pin/123/"/><a href="https://www.pinterest.com/pin/123/">pin</a><script>{"url":"https://v1.pinimg.com/x/master.m3u8"}</script>`;
  assert.deepEqual(parsePinterestHtml(html), []);
  assert.deepEqual(parsePinterestHtml(''), []);
});

test('1.13.4: fetchPinterestHtml يتابع رابط pin.it المختصر ويستخرج الصورة من صفحة البين', async () => {
  const html = `<meta property="og:title" content="صورة"/><meta property="og:image" content="${IMG}"/>`;
  const requested = [];
  const fetchImpl = async (url) => {
    requested.push(String(url));
    if (String(url) === 'https://pin.it/abc') {
      return { ok: true, url: 'https://www.pinterest.com/pin/281543726834368/', text: async () => html };
    }
    return { ok: false, status: 404, text: async () => '' };
  };
  const items = await fetchPinterestHtml('https://pin.it/abc', { fetchImpl });
  assert.equal(items.length, 1);
  assert.equal(items[0].url, IMG);
  assert.equal(items[0].type, 'image');
  assert.equal(requested[0], 'https://pin.it/abc');
});

test('1.13.4: fetchPinterestHtml يعيد المحاولة على رابط البين الرسمي لو الصفحة الأولى بلا وسائط', async () => {
  const requested = [];
  const html = `<meta property="og:image" content="${IMG}"/>`;
  const fetchImpl = async (url) => {
    requested.push(String(url));
    if (/www\.pinterest\.com\/pin\/12345\/?$/.test(String(url))) {
      return { ok: true, url: 'https://www.pinterest.com/pin/12345/', text: async () => html };
    }
    return { ok: true, url: 'https://id.pinterest.com/pin/coffee--12345/', text: async () => '<html>no media</html>' };
  };
  const items = await fetchPinterestHtml('https://id.pinterest.com/pin/coffee--12345/', { fetchImpl });
  assert.equal(items.length, 1);
  assert.equal(items[0].url, IMG);
  assert.ok(requested.some((u) => u === 'https://www.pinterest.com/pin/12345/'), requested.join(','));
});

test('1.13.4: fetchPinterestMediaItems يرجّع الصورة من صفحة البين لما يسقط مزوّد nezuko', async () => {
  const html = `<meta property="og:title" content="قهوة"/><meta property="og:image" content="${IMG}"/>`;
  const called = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    called.push(u);
    if (u.includes('api.nezuko-wa.web.id')) {
      return { ok: false, status: 503, json: async () => ({ success: false }) };
    }
    if (u.includes('pinterest.com/pin/')) {
      return { ok: true, url: u, headers: { get: () => '' }, text: async () => html, json: async () => ({}) };
    }
    return { ok: false, status: 404, headers: { get: () => '' }, text: async () => '', json: async () => ({}) };
  };
  const items = await fetchPinterestMediaItems('https://www.pinterest.com/pin/281543726834368/', fetchImpl);
  assert.equal(items.length, 1);
  assert.equal(items[0].url, IMG);
  assert.equal(items[0].type, 'image');
  assert.equal(items[0].title, 'قهوة');
  assert.ok(called.some((u) => u.includes('api.nezuko-wa.web.id')), 'جرّب nezuko أولًا');
});

test('1.13.4: fetchPinterestMediaItems يجرّب Pinterest resource API إذا فشلت الصفحة', async () => {
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('api.nezuko-wa.web.id')) return { ok: false, status: 503, json: async () => ({ success: false }) };
    if (u.includes('pinterest.com/resource/PinResource/get')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => '' },
        text: async () => '',
        json: async () => ({
          resource_response: {
            data: {
              title: 'بين تجربة',
              images: { orig: { url: ORIG } },
              videos: { video_list: { V_720P: { url: VID, width: 720 } } }
            }
          }
        })
      };
    }
    return { ok: false, status: 500, headers: { get: () => '' }, text: async () => '', json: async () => ({}) };
  };
  const items = await fetchPinterestMediaItems('https://www.pinterest.com/pin/999/', fetchImpl);
  assert.ok(items.length >= 2, JSON.stringify(items));
  assert.equal(items[0].type, 'video');
  assert.equal(items[0].url, VID);
  assert.ok(items.some((it) => it.url === ORIG && it.type === 'image'));
  assert.equal(items[0].title, 'بين تجربة');
});

test('1.13.4: fetchPinterestMediaItems يرجّع [] إذا فشلت كل المصادر', async () => {
  const fetchImpl = async () => ({ ok: false, status: 500, headers: { get: () => '' }, text: async () => '', json: async () => ({}) });
  const items = await fetchPinterestMediaItems('https://www.pinterest.com/pin/1/', fetchImpl);
  assert.deepEqual(items, []);
});
