/**
 * ملف: test/calc.test.js
 * اختبارات الحاسبة الآمنة: الأولويات، الأقواس، الأرقام العربية، ورفض الحقن.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { safeCalc, normalizeExpression } from '../src/lib/calc.js';

test('حساب العمليات الأساسية والأولويات', () => {
  assert.deepEqual(safeCalc('1+2*3'), { ok: true, value: 7 });
  assert.deepEqual(safeCalc('(1+2)*3'), { ok: true, value: 9 });
  assert.deepEqual(safeCalc('10/4'), { ok: true, value: 2.5 });
  assert.deepEqual(safeCalc('2^3^2'), { ok: true, value: 512 });
  assert.deepEqual(safeCalc('-5+10'), { ok: true, value: 5 });
  assert.deepEqual(safeCalc('17%5'), { ok: true, value: 2 });
});

test('دعم الأرقام والرموز العربية', () => {
  assert.equal(normalizeExpression('١٢ × ٣'), '12*3');
  assert.deepEqual(safeCalc('١٢ × ٣'), { ok: true, value: 36 });
  assert.deepEqual(safeCalc('١٥ ÷ ٣'), { ok: true, value: 5 });
  assert.deepEqual(safeCalc('10 − 4'), { ok: true, value: 6 });
});

test('رفض التعبيرات الخطرة أو غير الصالحة', () => {
  assert.equal(safeCalc('process.exit(1)').ok, false);
  assert.equal(safeCalc('1;2').ok, false);
  assert.equal(safeCalc('1/0').ok, false);
  assert.equal(safeCalc('(1+2').ok, false);
  assert.equal(safeCalc('').ok, false);
  assert.equal(safeCalc('1+2)').ok, false);
  assert.equal(safeCalc('a+1').ok, false);
});
