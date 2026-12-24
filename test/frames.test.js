/**
 * ملف: test/frames.test.js
 * اختبارات الإطارات المزخرفة وهوية المطوّر «محمد • haiderbyte».
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { frame, okFrame, errFrame, bullets, kv, BRAND, DEVELOPER, DIVIDER, sectionBar, header } from '../src/lib/frames.js';

test('إطار الرسالة يحتوي العنوان والأسطر وهوية المطوّر', () => {
  const out = frame('عنوان تجريبي', ['سطر أول', 'سطر ثاني']);
  assert.ok(out.includes('عنوان تجريبي'));
  assert.ok(out.includes('سطر أول'));
  assert.ok(out.includes('سطر ثاني'));
  assert.ok(out.includes('محمد • haiderbyte'));
  assert.ok(out.includes('╭༺'));
  assert.ok(out.includes('╰༺'));
  assert.equal(out.split('\n').length, 4);
  assert.equal(out.split('\n')[1], '┃ سطر أول');
});

test('الإطار يتعامل مع النص الفارغ والأسطر المتعددة', () => {
  const out = frame('', []);
  assert.ok(out.includes(BRAND));
  const multi = frame('عنوان', ['أ\nب']);
  assert.ok(multi.includes('┃ أ'));
  assert.ok(multi.includes('┃ ب'));
  const noFooter = frame('عنوان', ['x'], { footer: null });
  assert.ok(!noFooter.includes(BRAND));
});

test('أطر النجاح والخطأ والعناصر المساعدة', () => {
  assert.ok(okFrame('تم الحفظ').includes('✅'));
  assert.ok(errFrame('صار خطأ').includes('⚠️'));
  assert.deepEqual(bullets(['a', '', 'b']), ['• a', '• b']);
  assert.equal(kv('المستوى', '3'), '• المستوى: 3');
  assert.ok(DIVIDER.includes('─'));
  assert.ok(sectionBar('قسم').includes('قسم'));
  assert.ok(header('قائمة', 'وصف').includes('قائمة'));
  assert.equal(DEVELOPER.name, 'محمد');
  assert.equal(DEVELOPER.handle, 'haiderbyte');
});
