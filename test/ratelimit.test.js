import test from 'node:test';
import assert from 'node:assert/strict';
import { SlidingWindowLimiter, Cooldowns, formatDuration } from '../src/lib/ratelimit.js';

test('حد المعدل بنافذة منزلقة', () => {
  let now = 1000;
  const rl = new SlidingWindowLimiter({ limit: 2, windowMs: 1000, now: () => now });
  assert.equal(rl.check('u').allowed, true);
  now += 100;
  assert.equal(rl.check('u').allowed, true);
  now += 100;
  const third = rl.check('u');
  assert.equal(third.allowed, false);
  assert.equal(third.retryAfterMs, 800);
  // مفتاح آخر مستقل
  assert.equal(rl.check('other').allowed, true);
  // بعد انتهاء النافذة يرجع
  now += 900;
  assert.equal(rl.check('u').allowed, true);
});

test('فترات التباطؤ', () => {
  let now = 0;
  const cd = new Cooldowns(() => now);
  assert.equal(cd.remaining('a'), 0);
  cd.set('a', 5000);
  assert.equal(cd.remaining('a'), 5000);
  now += 2000;
  assert.equal(cd.remaining('a'), 3000);
  now += 4000;
  assert.equal(cd.remaining('a'), 0);
  cd.set('b', 1000);
  cd.clear('b');
  assert.equal(cd.remaining('b'), 0);
});

test('تنسيق المدة', () => {
  assert.equal(formatDuration(45_000), '45 ث');
  assert.equal(formatDuration(90_000), '1 د 30 ث');
  assert.equal(formatDuration(3_660_000), '1 س 1 د');
});
