import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeArabic,
  normalizeDigits,
  parseCommand,
  parsePositiveInt,
  extractTargetJid,
  jidUser,
  truncate
} from '../src/lib/text.js';

test('تطبيع الأرقام العربية', () => {
  assert.equal(normalizeDigits('١٢٣٤٥٦٧٨٩٠'), '1234567890');
  assert.equal(normalizeDigits('۰۱۲۳'), '0123');
});

test('تطبيع العربية للأوامر', () => {
  assert.equal(normalizeArabic('سُرْعَة'), 'سرعه');
  assert.equal(normalizeArabic('أَحْمَد'), 'احمد');
  assert.equal(normalizeArabic('  هدية  '), 'هديه');
  assert.equal(normalizeArabic('مُتَصَدِّرِين'), 'متصدرين');
});

test('تطبيع الهمزات والتاء المربوطة والمسافات والشرطات السفلية', () => {
  assert.equal(normalizeArabic('الأوامر'), 'الاوامر');
  assert.equal(normalizeArabic('اوامر'), 'اوامر');
  assert.equal(normalizeArabic('إعدادات'), normalizeArabic('اعدادات'));
  assert.equal(normalizeArabic('منع_الروابط'), normalizeArabic('منع الروابط'));
  assert.equal(normalizeArabic('اعاده_تشغيل'), normalizeArabic('اعادة تشغيل'));
  assert.equal(normalizeArabic('  سرقة   فلان  '), 'سرقه فلان');
});

test('تحليل الأوامر بالبادئات', () => {
  const c = parseCommand('.عمل', ['.', '!']);
  assert.equal(c.isCommand, true);
  assert.equal(c.name, 'عمل');
  assert.equal(c.rest, '');

  const c2 = parseCommand('!ذكاء وش أفضل وقت للمذاكرة؟', ['.', '!']);
  assert.equal(c2.name, 'ذكاء');
  assert.equal(c2.rest, 'وش أفضل وقت للمذاكرة؟');
  assert.deepEqual(c2.args, ['وش', 'أفضل', 'وقت', 'للمذاكرة؟']);

  const c3 = parseCommand('/فوتوشوب اجعله مبتسمًا', ['/']);
  assert.equal(c3.name, 'فوتوشوب');
  assert.equal(c3.rest, 'اجعله مبتسمًا');
});

test('ليست كل رسالة أمرًا', () => {
  assert.equal(parseCommand('سلام عليكم', ['.']).isCommand, false);
  assert.equal(parseCommand('.', ['.']).isCommand, false);
  assert.equal(parseCommand('', ['.']).isCommand, false);
});

test('أرقام صحيحة موجبة', () => {
  assert.equal(parsePositiveInt('١٢٣'), 123);
  assert.equal(parsePositiveInt('abc'), null);
  assert.equal(parsePositiveInt('-5'), 5);
  assert.equal(parsePositiveInt('999999999999999999999'), 1_000_000_000);
});

test('استخراج الهدف من الإشارات أو الرد', () => {
  const sender = '967700000001@s.whatsapp.net';
  assert.equal(
    extractTargetJid({ mentioned: [sender, '967700000002@s.whatsapp.net'], sender }),
    '967700000002@s.whatsapp.net'
  );
  assert.equal(
    extractTargetJid({ mentioned: [], quotedParticipant: '967700000003@s.whatsapp.net', sender }),
    '967700000003@s.whatsapp.net'
  );
  assert.equal(extractTargetJid({ mentioned: [], quotedParticipant: sender, sender }), null);
});

test('أجزاء JID', () => {
  assert.equal(jidUser('967700000001@s.whatsapp.net'), '967700000001');
  assert.equal(jidUser('12345:7@s.whatsapp.net'), '12345');
  assert.equal(jidUser(null), '');
});

test('اقتطاع النص', () => {
  assert.equal(truncate('abd', 3), 'abd');
  assert.equal(truncate('abcdef', 4), 'abc…');
});
