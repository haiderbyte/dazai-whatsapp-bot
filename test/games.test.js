/**
 * ملف: test/games.test.js
 * اختبارات منطق الألعاب: حجر/ورقة/مقص، التحدي الحسابي، الكويز، التخمين.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  judgeRps,
  botRpsChoice,
  QUIZ_BANK,
  RIDDLES,
  JOKES,
  TRUTHS,
  DARES,
  FORTUNES,
  RANDOM_NAMES,
  pickQuiz,
  pickRiddle,
  mathQuestion,
  newGuessGame,
  checkGuess
} from '../src/data/games.js';

test('حجر ورقة مقص: كل الحالات', () => {
  assert.equal(judgeRps('حجر', 'مقص'), 'win');
  assert.equal(judgeRps('ورقة', 'حجر'), 'win');
  assert.equal(judgeRps('مقص', 'ورقة'), 'win');
  assert.equal(judgeRps('حجر', 'ورقة'), 'lose');
  assert.equal(judgeRps('ورقة', 'مقص'), 'lose');
  assert.equal(judgeRps('مقص', 'حجر'), 'lose');
  assert.equal(judgeRps('حجر', 'حجر'), 'draw');
  assert.equal(botRpsChoice(() => 0), 'حجر');
  assert.equal(botRpsChoice(() => 0.5), 'ورقة');
});

test('بنوك المحتوى النظيف سليمة', () => {
  assert.ok(QUIZ_BANK.length >= 10);
  for (const q of QUIZ_BANK) {
    assert.equal(q.options.length, 4);
    assert.ok(q.answer >= 0 && q.answer < 4);
  }
  assert.ok(RIDDLES.length >= 5 && RIDDLES.every((r) => r.q && r.a));
  assert.ok(JOKES.length >= 5 && JOKES.every((j) => j.length > 5));
  assert.ok(TRUTHS.length >= 5 && DARES.length >= 5);
  assert.ok(FORTUNES.length >= 4 && RANDOM_NAMES.length >= 10);
  assert.equal(pickQuiz(() => 0), QUIZ_BANK[0]);
  assert.equal(pickRiddle(() => 0), RIDDLES[0]);
});

test('التحدي الحسابي يعطي إجابة صحيحة', () => {
  for (const level of ['easy', 'medium', 'hard']) {
    const q = mathQuestion(level, () => 0.4);
    assert.ok(q.text.includes('='));
    assert.equal(Number.isInteger(q.answer), true);
  }
  const q = mathQuestion('easy', () => 0.4);
  assert.equal(q.text, '7 + 7 = ؟');
  assert.equal(q.answer, 14);
});

test('لعبة تخمين الرقم', () => {
  const g = newGuessGame(() => 0.5);
  assert.equal(g.target, 51);
  assert.deepEqual(checkGuess(g, 50), { ok: true, result: 'low' });
  assert.deepEqual(checkGuess(g, 60), { ok: true, result: 'high' });
  assert.deepEqual(checkGuess(g, 51), { ok: true, result: 'correct' });
  assert.equal(g.tries, 3);
  assert.equal(checkGuess(g, 'abc').ok, false);
});
