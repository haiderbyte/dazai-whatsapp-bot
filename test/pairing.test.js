import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePhone,
  isValidPhone,
  formatPairingInstructions,
  askForPhone,
  PAIRING_STEPS,
  QR_FALLBACK_NOTICE,
  INVALID_PHONE_MESSAGE
} from '../src/lib/pairing.js';

test('تنظيف الرقم: يزيل + والمسافات والشرطات و00 الدولية', () => {
  assert.equal(normalizePhone('+967 778 668 253'), '967778668253');
  assert.equal(normalizePhone('00967-778-668-253'), '967778668253');
  assert.equal(normalizePhone(' 967778668253 '), '967778668253');
});

test('تنظيف الرقم: يحوّل الأرقام العربية والفارسية', () => {
  assert.equal(normalizePhone('٩٦٧٧٧٨٦٦٨٢٥٣'), '967778668253');
  assert.equal(normalizePhone('+٩٦٧ ٧٧٨ ٦٦٨ ٢٥٣'), '967778668253');
  assert.equal(normalizePhone('۹۶۷۷۷۸۶۶۸۲۵۳'), '967778668253');
});

test('تنظيف الرقم: غير الأرقام يُرجع نصًا فارغًا', () => {
  assert.equal(normalizePhone('abc'), '');
  assert.equal(normalizePhone(''), '');
  assert.equal(normalizePhone(null), '');
});

test('التحقق من الرقم الدولي', () => {
  assert.equal(isValidPhone('967778668253'), true);
  assert.equal(isValidPhone('15551234567'), true);
  assert.equal(isValidPhone('123'), false);
  assert.equal(isValidPhone('067778668253'), false);
  assert.equal(isValidPhone('9677786682531234'), false);
  assert.equal(isValidPhone('+967778668253'), false);
});

test('خطوات الربط تحتوي الكود وعبارة واتساب الصحيحة', () => {
  const text = formatPairingInstructions({ phone: '967778668253', code: 'ABCD1234' });
  assert.ok(text.includes('ABCD1234'));
  assert.ok(text.includes('967778668253'));
  assert.ok(text.includes(PAIRING_STEPS));
  assert.ok(text.includes('افتح واتساب ← الأجهزة المرتبطة ← ربط جهاز ← ربط برقم الهاتف'));
});

test('رسالة QR البديل تذكر BOT_PHONE', () => {
  assert.ok(QR_FALLBACK_NOTICE.includes('BOT_PHONE'));
  assert.ok(QR_FALLBACK_NOTICE.includes('QR'));
});

test('askForPhone: يقبل الرقم الصالح ويرجعه منظفًا', async () => {
  const asked = [];
  const phone = await askForPhone({
    ask: async (q) => {
      asked.push(q);
      return '+967 778 668 253';
    }
  });
  assert.equal(phone, '967778668253');
  assert.equal(asked.length, 1);
});

test('askForPhone: الإدخال الفارغ يعني QR', async () => {
  let calls = 0;
  const phone = await askForPhone({
    ask: async () => {
      calls += 1;
      return '';
    }
  });
  assert.equal(phone, '');
  assert.equal(calls, 1);
});

test('askForPhone: يعيد السؤال عند رقم خاطئ ثم يقبل الصحيح', async () => {
  const answers = ['مرحبا', '123', '٩٦٧٧٧٨٦٦٨٢٥٣'];
  const logs = [];
  const phone = await askForPhone({
    ask: async () => answers.shift() ?? '',
    log: (line) => logs.push(line)
  });
  assert.equal(phone, '967778668253');
  assert.equal(logs.length, 2);
  assert.equal(logs[0], INVALID_PHONE_MESSAGE);
});

test('askForPhone: ثلاث محاولات خاطئة ترجع QR', async () => {
  let calls = 0;
  const phone = await askForPhone({
    ask: async () => {
      calls += 1;
      return '12';
    },
    log: () => {}
  });
  assert.equal(phone, '');
  assert.equal(calls, 3);
});
