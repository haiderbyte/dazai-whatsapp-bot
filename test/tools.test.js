/**
 * ملف: test/tools.test.js
 * اختبارات الأدوات: عكس النص، الإحصاء، مورس، الوقت، الاختيار العشوائي.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reverseText,
  countText,
  morseEncode,
  morseDecode,
  pickRandom,
  randomInt,
  parseChoices,
  formatTimeInfo,
  humanDuration,
  formatUptime,
  normalizePhone
} from '../src/lib/tools.js';

test('عكس النص وإحصاء الكلمات', () => {
  assert.equal(reverseText('abc'), 'cba');
  assert.equal(reverseText('ab\ncd'), 'ba\ndc');
  assert.deepEqual(countText('مرحبا بالعالم'), { words: 2, chars: 13, lines: 1 });
  assert.deepEqual(countText(''), { words: 0, chars: 0, lines: 0 });
});

test('مورس: تشفير ثم فك', () => {
  const enc = morseEncode('SOS 123');
  assert.equal(enc.ok, true);
  assert.equal(enc.value, '... --- ... / .---- ..--- ...--');
  const dec = morseDecode(enc.value);
  assert.deepEqual(dec, { ok: true, value: 'SOS 123' });
  assert.equal(morseEncode('مرحبا').ok, false);
  assert.equal(morseDecode('......').ok, false);
});

test('الاختيار العشوائي والأرقام واقتراح الخيارات', () => {
  assert.equal(pickRandom(['a', 'b'], () => 0), 'a');
  assert.equal(pickRandom(['a', 'b'], () => 0.99), 'b');
  assert.equal(randomInt(1, 6, () => 0), 1);
  assert.equal(randomInt(1, 6, () => 0.999), 6);
  assert.deepEqual(parseChoices('شاي، قهوة\nعصير'), ['شاي', 'قهوة', 'عصير']);
});

test('الوقت والتاريخ والمدة', () => {
  const info = formatTimeInfo(new Date('2026-12-24T16:00:00Z'), 'Asia/Aden');
  assert.equal(info.time, '19:00:00');
  assert.ok(info.gregorian.length > 0);
  assert.ok(info.weekday.length > 0);
  assert.equal(humanDuration(65_000), '1 دقيقة');
  assert.equal(humanDuration(3_600_000), '1 ساعة');
  assert.equal(formatUptime(1000, 1000), '0 ثانية');
  assert.equal(normalizePhone('+967 778 668 253'), '967778668253');
  assert.equal(normalizePhone('abc'), null);
});
