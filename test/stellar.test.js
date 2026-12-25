/**
 * ملف: test/stellar.test.js
 * اختبارات مزوّد التحميل Stellar Labs (1.7.0): استخراج الوسائط من أشكال
 * الردود المختلفة، المفتاح من STELLAR_KEY، أخطاء واضحة (مفتاح ناقص/خطأ API/
 * بلا وسائط) بطلب fetch وهمي، وأوامر .تيك/.انستا/.بينترست/.تحميل.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ProviderHub,
  DOWNLOAD_PROVIDERS,
  extractStellarMedia,
  stellarKey
} from '../src/lib/providers.js';
import { detectPlatform, downloadErrorMessage } from '../src/plugins/downloads.js';
import { buildRegistry } from '../src/commands/index.js';

function jsonRes(obj, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => obj
  };
}

test('extractStellarMedia: أشكال شائعة ومصفوفة روابط ورد فارغ', () => {
  const a = extractStellarMedia({
    status: true,
    data: {
      title: 'فيديو تجربة',
      video: 'https://cdn.example.com/v.mp4',
      images: ['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg']
    }
  });
  assert.equal(a.title, 'فيديو تجربة');
  assert.equal(a.video, 'https://cdn.example.com/v.mp4');
  assert.deepEqual(a.images, ['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg']);

  const b = extractStellarMedia({ result: { url: 'https://cdn.example.com/clip.mp4' } });
  assert.equal(b.video, 'https://cdn.example.com/clip.mp4');

  const c = extractStellarMedia(['https://cdn.example.com/p1.jpg', 'https://cdn.example.com/p2.png']);
  assert.deepEqual(c.images, ['https://cdn.example.com/p1.jpg', 'https://cdn.example.com/p2.png']);

  const d = extractStellarMedia({ data: { audio: 'https://cdn.example.com/s.mp3' } });
  assert.equal(d.audio, 'https://cdn.example.com/s.mp3');

  const e = extractStellarMedia({ nested: { media: [{ video_hd: 'https://cdn.example.com/hd.mp4' }] } });
  assert.equal(e.video, 'https://cdn.example.com/hd.mp4');

  assert.equal(extractStellarMedia({ status: false, message: 'error' }), null);
  assert.equal(extractStellarMedia(null), null);
});

test('stellarKey: من البيئة أولًا ثم من الإعداد', () => {
  assert.equal(stellarKey({ env: { STELLAR_KEY: ' env-key ' }, cfg: { stellar: { key: 'cfg' } } }), 'env-key');
  assert.equal(stellarKey({ env: {}, cfg: { stellar: { key: 'cfg-key' } } }), 'cfg-key');
  assert.equal(stellarKey({}), '');
});

test('Stellar: بلا مفتاح خطأ missing_key واضح', async () => {
  const hub = new ProviderHub({ enabled: true }, { fetchImpl: async () => jsonRes({}), env: {} });
  await assert.rejects(
    () => hub.download({ url: 'https://vt.tiktok.com/xyz', kind: 'tiktok' }),
    (err) => err.code === 'missing_key'
  );
  assert.match(downloadErrorMessage({ code: 'missing_key' }), /STELLAR_KEY/);
});

test('Stellar: يبني الرابط بالمفتاح ويستخرج الفيديو والصورة', async () => {
  let called = '';
  const fake = async (url) => {
    called = url;
    return jsonRes({
      data: {
        title: 'tiktok clip',
        video: 'https://cdn.example.com/v.mp4',
        images: ['https://cdn.example.com/a.jpg']
      }
    });
  };
  const hub = new ProviderHub(
    { enabled: true, download: ['stellar-tiktok'] },
    { fetchImpl: fake, env: { STELLAR_KEY: 'k 123' } }
  );
  const out = await hub.download({ url: 'https://www.tiktok.com/@u/video/1', kind: 'tiktok' });
  assert.ok(called.startsWith('https://api.stellarwa.xyz/dl/tiktok?key=k%20123&url='));
  assert.ok(called.includes('tiktok.com'));
  assert.equal(out.video, 'https://cdn.example.com/v.mp4');
  assert.deepEqual(out.images, ['https://cdn.example.com/a.jpg']);
  assert.equal(out.platform, 'tiktok');
  assert.equal(out.provider, 'stellar-tiktok');
  assert.equal(DOWNLOAD_PROVIDERS['stellar-tiktok'].media, 'tiktok');
});

test('Stellar: خطأ API ورد بلا وسائط', async () => {
  const hubErr = new ProviderHub(
    { enabled: true, download: ['stellar-instagram'] },
    { fetchImpl: async () => jsonRes({ message: 'error' }, 500), env: { STELLAR_KEY: 'k' } }
  );
  await assert.rejects(
    () => hubErr.download({ url: 'https://instagram.com/p/abc', kind: 'instagram' }),
    (err) => err.code === 'http'
  );
  assert.match(downloadErrorMessage({ code: 'http' }), /ردّت بخطأ/);

  const hubEmpty = new ProviderHub(
    { enabled: true, download: ['stellar-pinterest'] },
    { fetchImpl: async () => jsonRes({ status: false, message: 'No media' }), env: { STELLAR_KEY: 'k' } }
  );
  await assert.rejects(
    () => hubEmpty.download({ url: 'https://pin.it/abc', kind: 'pinterest' }),
    (err) => err.code === 'empty'
  );
  assert.match(downloadErrorMessage({ code: 'empty' }), /ما لقيت وسائط/);
});

test('أوامر التحميل: .تيك/.انستا/.بينترست مسجّلة وكشف المنصّة من الرابط', () => {
  const reg = buildRegistry();
  assert.equal(reg.findByName('تيك').id, 'tiktok');
  assert.equal(reg.findByName('انستا').id, 'instagram');
  assert.equal(reg.findByName('بينترست').id, 'pinterest');
  assert.equal(reg.resolveCommandText('تيك https://vt.tiktok.com/x').command.id, 'tiktok');
  assert.equal(reg.resolveCommandText('انستا https://instagr.am/p/x').command.id, 'instagram');
  assert.equal(reg.findByName('تحميل').id, 'download');

  assert.equal(detectPlatform('https://www.tiktok.com/@a/video/1'), 'tiktok');
  assert.equal(detectPlatform('https://vm.tiktok.com/ZM'), 'tiktok');
  assert.equal(detectPlatform('https://www.instagram.com/reel/abc/'), 'instagram');
  assert.equal(detectPlatform('https://pin.it/abc'), 'pinterest');
  assert.equal(detectPlatform('https://www.pinterest.com/pin/123/'), 'pinterest');
  assert.equal(detectPlatform('https://youtu.be/x'), 'youtube');
  assert.equal(detectPlatform('https://example.com/x'), null);
});
