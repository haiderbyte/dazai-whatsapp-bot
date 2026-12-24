import test from 'node:test';
import assert from 'node:assert/strict';
import { containsLink, sanitizeText, isSafeRemoteUrl, LruCache, extractMessageText } from '../src/lib/safety.js';

test('كشف الروابط', () => {
  assert.equal(containsLink('شوف هذا https://example.com'), true);
  assert.equal(containsLink('رابط المجموعة chat.whatsapp.com/ABC123'), true);
  assert.equal(containsLink('كلمني wa.me/967700000000'), true);
  assert.equal(containsLink('موقع www.test.com'), true);
  assert.equal(containsLink('ملف site.io هنا'), true);
  assert.equal(containsLink('السلام عليكم'), false);
  assert.equal(containsLink('السعر 3.5 ريال'), false);
  assert.equal(containsLink('@967700000001'), false);
});

test('تنظيف النص من محارف التحكم واقتطاعه', () => {
  const s = sanitizeText('أهلًا\u0000\u0007\nبكم', 100);
  assert.equal(s, 'أهلًا\nبكم');
  assert.equal(sanitizeText('abc', 2), 'a…');
});

test('فحص عناوين SSRF', () => {
  assert.equal(isSafeRemoteUrl('https://example.com/api'), true);
  assert.equal(isSafeRemoteUrl('http://example.com'), false);
  assert.equal(isSafeRemoteUrl('https://127.0.0.1/x'), false);
  assert.equal(isSafeRemoteUrl('https://192.168.1.5/x'), false);
  assert.equal(isSafeRemoteUrl('https://10.0.0.1'), false);
  assert.equal(isSafeRemoteUrl('https://localhost:3200'), false);
  assert.equal(isSafeRemoteUrl('not a url'), false);
});

test('ذاكرة LRU تحتفظ بالحد', () => {
  const c = new LruCache(2);
  c.set('a', 1);
  c.set('b', 2);
  c.get('a'); // a أصبح أحدث
  c.set('c', 3); // b يُحذف
  assert.equal(c.get('b'), undefined);
  assert.equal(c.get('a'), 1);
  assert.equal(c.get('c'), 3);
  assert.equal(c.size, 2);
});

test('استخراج نص الرسائل', () => {
  assert.equal(extractMessageText({ conversation: 'هلا' }), 'هلا');
  assert.equal(extractMessageText({ extendedTextMessage: { text: '.عمل' } }), '.عمل');
  assert.equal(extractMessageText({ imageMessage: { caption: '.فوتوشوب' } }), '.فوتوشوب');
  assert.equal(extractMessageText({ templateButtonReplyMessage: { selectedId: 'cmd:work' } }), 'cmd:work');
  assert.equal(
    extractMessageText({ interactiveResponseMessage: { nativeFlowResponseMessage: { paramsJson: '{"id":"cmd:gift"}' } } }),
    'cmd:gift'
  );
  assert.equal(extractMessageText(null), '');
});
