/**
 * ملف: test/menu-image.test.js
 * اختبارات صورة رأس القائمة: تحويل مسار الإعدادات، تحميل الصورة وفحص نوعها،
 *         الذاكرة المؤقتة، ووجود صورة المستودع الافتراضية صالحة.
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
  resolveMenuImagePath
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

  const img = loadMenuImage({ menuImage: 'ok.jpg' }, dir);
  assert.equal(img.mimetype, 'image/jpeg');
  assert.deepEqual(img.buffer, JPEG_BYTES);

  assert.equal(loadMenuImage({ menuImage: 'notimage.txt' }, dir), null);
  assert.equal(loadMenuImage({ menuImage: 'missing.jpg' }, dir), null);
  assert.equal(loadMenuImage({ menuImage: '' }, dir), null);
  assert.equal(loadMenuImage({ menuImage: 'ok.jpg' }, dir, { maxBytes: 4 }), null);

  // الذاكرة المؤقتة ترجع نفس الصورة ثم تتحدث لو تغيّر الملف
  fs.writeFileSync(path.join(dir, 'ok.jpg'), Buffer.concat([JPEG_BYTES, Buffer.from([0x01, 0x02])]));
  const updated = loadMenuImage({ menuImage: 'ok.jpg' }, dir);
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
  const img = loadMenuImage({}, DEFAULT_ROOT);
  assert.ok(img, 'تعذّر تحميل صورة القائمة الافتراضية');
  assert.equal(img.mimetype, 'image/jpeg');
  assert.ok(img.buffer.length > 1000 && img.buffer.length < MENU_IMAGE_MAX_BYTES);
  assert.equal(detectImageMime(img.buffer), 'image/jpeg');
});
