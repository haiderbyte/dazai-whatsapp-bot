/**
 * ملف: test/menu-image.test.js
 * اختبارات صورة رأس القائمة: تحويل مسار الإعدادات، تحميل الصورة وفحص نوعها،
 *         الذاكرة المؤقتة، وجود صورة المستودع الافتراضية صالحة، والرابط
 *         الخارجي (MENU_IMAGE_URL / menuImageUrl) مع الرجوع للملف المحلي.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_MENU_IMAGE,
  DEFAULT_ROOT,
  MENU_IMAGE_MAX_BYTES,
  clearMenuImageCache,
  detectImageMime,
  loadMenuImage,
  resolveMenuImagePath,
  resolveMenuImageUrl,
  prefetchMenuImage,
  menuImageCachePath
} from '../src/lib/menu-image.js';

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);

test('resolveMenuImagePath: الافتراضي، النسبي، المطلق، والتعطيل', () => {
  assert.equal(resolveMenuImagePath({}, '/repo'), path.resolve('/repo', DEFAULT_MENU_IMAGE));
  assert.equal(resolveMenuImagePath({ menuImage: 'img/x.png' }, '/repo'), path.resolve('/repo', 'img/x.png'));
  assert.equal(resolveMenuImagePath({ menuImage: '/abs/menu.jpg' }, '/repo'), '/abs/menu.jpg');
  for (const off of ['', '   ', 'none', 'OFF', '0', 'false']) {
    assert.equal(resolveMenuImagePath({ menuImage: off }, '/repo'), null, `يجب تعطيل: ${off}`);
  }
});

test('loadMenuImage يقرأ صورة JPEG/PNG صالحة ويرفض غير الصور والأكبر من الحد', () => {
  clearMenuImageCache();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'menu-img-'));
  fs.writeFileSync(path.join(dir, 'ok.jpg'), JPEG_BYTES);
  fs.writeFileSync(path.join(dir, 'notimage.txt'), 'hello world this is not an image');

  const img = loadMenuImage({ menuImage: 'ok.jpg' }, dir, { env: {} });
  assert.equal(img.mimetype, 'image/jpeg');
  assert.deepEqual(img.buffer, JPEG_BYTES);

  assert.equal(loadMenuImage({ menuImage: 'notimage.txt' }, dir, { env: {} }), null);
  assert.equal(loadMenuImage({ menuImage: 'missing.jpg' }, dir, { env: {} }), null);
  assert.equal(loadMenuImage({ menuImage: '' }, dir, { env: {} }), null);
  assert.equal(loadMenuImage({ menuImage: 'ok.jpg' }, dir, { maxBytes: 4, env: {} }), null);

  // الذاكرة المؤقتة ترجع نفس الصورة ثم تتحدث لو تغيّر الملف
  fs.writeFileSync(path.join(dir, 'ok.jpg'), Buffer.concat([JPEG_BYTES, Buffer.from([0x01, 0x02])]));
  const updated = loadMenuImage({ menuImage: 'ok.jpg' }, dir, { env: {} });
  assert.ok(updated.buffer.length > JPEG_BYTES.length);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('detectImageMime يتعرف على JPEG وPNG وWEBP ويرفض غيرها', () => {
  assert.equal(detectImageMime(JPEG_BYTES), 'image/jpeg');
  assert.equal(detectImageMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])), 'image/png');
  assert.equal(detectImageMime(Buffer.from('RIFF0000WEBP', 'ascii')), 'image/webp');
  assert.equal(detectImageMime(Buffer.from('not an image at all')), null);
});

test('صورة القائمة الافتراضية assets/menu.jpg موجودة في المستودع وصالحة', () => {
  const file = path.join(DEFAULT_ROOT, 'assets', 'menu.jpg');
  assert.ok(fs.existsSync(file), 'assets/menu.jpg غير موجود');
  const img = loadMenuImage({}, DEFAULT_ROOT, { env: {} });
  assert.ok(img, 'تعذّر تحميل صورة القائمة الافتراضية');
  assert.equal(img.mimetype, 'image/jpeg');
  assert.ok(img.buffer.length > 1000 && img.buffer.length < MENU_IMAGE_MAX_BYTES);
  assert.equal(detectImageMime(img.buffer), 'image/jpeg');
});

test('resolveMenuImageUrl: https فقط، ومن MENU_IMAGE_URL أو menuImageUrl', () => {
  assert.equal(resolveMenuImageUrl({ menuImageUrl: 'https://cdn.jsdelivr.net/x/menu.jpg' }, {}), 'https://cdn.jsdelivr.net/x/menu.jpg');
  assert.equal(resolveMenuImageUrl({}, { MENU_IMAGE_URL: 'https://files.catbox.moe/abc.jpg' }), 'https://files.catbox.moe/abc.jpg');
  assert.equal(resolveMenuImageUrl({ menuImageUrl: 'https://a.test/x.jpg' }, { MENU_IMAGE_URL: 'https://b.test/y.jpg' }), 'https://b.test/y.jpg');
  assert.equal(resolveMenuImageUrl({ menuImageUrl: 'http://a.test/x.jpg' }, {}), null);
  for (const off of ['', '   ', 'none', 'off', 'OFF', '0', 'false']) {
    assert.equal(resolveMenuImageUrl({ menuImageUrl: off }, {}), null, `يجب تعطيل: ${off}`);
  }
});

test('صورة القائمة من رابط خارجي: تُنزَّل وتُستخدم بدل المحلية، وعند الفشل رجوع للمحلية', async () => {
  clearMenuImageCache();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'menu-url-'));
  fs.writeFileSync(path.join(dir, 'menu.jpg'), JPEG_BYTES);
  const url = 'https://cdn.jsdelivr.net/gh/haiderbyte/dazai-whatsapp-bot@main/assets/menu.jpg';
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const cfg = { menuImage: 'menu.jpg', menuImageUrl: url };
  const okFetch = async (u) => {
    assert.equal(u, url);
    return {
      ok: true,
      status: 200,
      headers: { get: (h) => (h === 'content-type' ? 'image/png' : h === 'content-length' ? String(pngBytes.length) : null) },
      arrayBuffer: async () => pngBytes.buffer.slice(pngBytes.byteOffset, pngBytes.byteOffset + pngBytes.byteLength)
    };
  };

  // قبل التنزيل: الرجوع للملف المحلي
  clearMenuImageCache();
  const before = loadMenuImage(cfg, dir, { env: {} });
  assert.equal(before.source, 'file');
  assert.equal(before.mimetype, 'image/jpeg');

  // نجاح التنزيل: صار الرابط هو المستخدم
  const saved = await prefetchMenuImage(cfg, dir, { fetchImpl: okFetch, env: {} });
  assert.equal(saved, menuImageCachePath(dir, url));
  assert.ok(fs.existsSync(saved));
  clearMenuImageCache();
  const after = loadMenuImage(cfg, dir, { env: {} });
  assert.equal(after.source, 'url');
  assert.equal(after.mimetype, 'image/png');
  assert.deepEqual(after.buffer, pngBytes);

  // رابط غير متاح (خطأ شبكة/HTTP): نرجع للملف المحلي
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'menu-url2-'));
  fs.writeFileSync(path.join(dir2, 'menu.jpg'), JPEG_BYTES);
  const failFetch = async () => ({ ok: false, status: 503, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) });
  assert.equal(await prefetchMenuImage(cfg, dir2, { fetchImpl: failFetch, env: {} }), null);
  const fallback = loadMenuImage(cfg, dir2, { env: {} });
  assert.equal(fallback.source, 'file');
  assert.deepEqual(fallback.buffer, JPEG_BYTES);

  // محتوى مو صورة: يُرفض
  const badFetch = async () => ({
    ok: true,
    status: 200,
    headers: { get: (h) => (h === 'content-type' ? 'text/html' : null) },
    arrayBuffer: async () => new TextEncoder().encode('<html>not image</html>').buffer
  });
  assert.equal(await prefetchMenuImage(cfg, dir2, { fetchImpl: badFetch, env: {}, force: true }), null);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(dir2, { recursive: true, force: true });
});
