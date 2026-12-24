import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  EconomyStore,
  defaultUser,
  levelOf,
  rollWork,
  rollGift,
  rollCrime,
  rollSteal
} from '../src/data/economy.js';

function seqRng(values) {
  let i = 0;
  return () => values[i++ % values.length];
}

test('رولات اللعب ضمن الحدود', () => {
  const w = rollWork(seqRng([0, 0]));
  assert.deepEqual(w, { gold: 40, xp: 10 });
  const w2 = rollWork(seqRng([0.999, 0.999]));
  assert.equal(w2.gold, 420);
  assert.equal(w2.xp, 45);

  const g = rollGift(seqRng([0, 0]));
  assert.deepEqual(g, { gold: 60, xp: 15 });

  const cSuccess = rollCrime(seqRng([0.1, 0, 0]));
  assert.equal(cSuccess.success, true);
  assert.equal(cSuccess.gold, 80);
  const cFail = rollCrime(seqRng([0.9, 0, 0]));
  assert.equal(cFail.success, false);
  assert.equal(cFail.gold, 40);
  assert.equal(cFail.xp, 0);

  const sSuccess = rollSteal({ rng: seqRng([0.1, 0.5]), targetGold: 1000 });
  assert.equal(sSuccess.success, true);
  assert.ok(sSuccess.amount >= 10 && sSuccess.amount <= 150);
  const sFail = rollSteal({ rng: seqRng([0.9, 0.5]), targetGold: 1000 });
  assert.equal(sFail.success, false);
  assert.ok(sFail.compensation >= 20 && sFail.compensation <= 100);
});

test('المستوى من الخبرة', () => {
  assert.equal(levelOf(0), 1);
  assert.equal(levelOf(499), 1);
  assert.equal(levelOf(500), 2);
  assert.equal(levelOf(1000, 500), 3);
});

test('مخزن الاقتصاد: رصيد وتحويل وحماية وترتيب', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dz-eco-'));
  let now = 10_000;
  const cfg = { minTransfer: 10, xpPerLevel: 500 };
  const eco = new EconomyStore({ dataDir: dir, config: cfg, now: () => now });

  const g = 'g1@g.us';
  const u1 = 'u1@s.whatsapp.net';
  const u2 = 'u2@s.whatsapp.net';
  eco.addGold(g, u1, 1000);
  eco.addXp(g, u1, 600);
  assert.equal(eco.getUser(g, u1).gold, 1000);

  // تحويل أقل من الحد
  assert.equal(eco.transfer(g, u1, u2, 5).reason, 'amount_too_small');
  // تحويل صحيح
  assert.deepEqual(eco.transfer(g, u1, u2, 200), { ok: true });
  assert.equal(eco.getUser(g, u2).gold, 200);
  assert.equal(eco.getUser(g, u1).gold, 800);
  // رصيد غير كافٍ
  assert.equal(eco.transfer(g, u2, u1, 500).reason, 'not_enough_gold');

  // حماية
  assert.equal(eco.hasShield(g, u1), false);
  eco.setUser(g, u1, { shieldUntil: now + 1000 });
  assert.equal(eco.hasShield(g, u1), true);
  now += 2000;
  assert.equal(eco.hasShield(g, u1), false);

  // تحذيرات تتراكم وتُصفّر بعد الانتهاء
  assert.equal(eco.addWarn(g, u2), 1);
  assert.equal(eco.addWarn(g, u2), 2);
  eco.resetWarns(g, u2);
  assert.equal(eco.getUser(g, u2).warns, 0);

  // الترتيب
  const top = eco.leaderboard(g, 5);
  assert.equal(top[0].jid, u1);
  assert.equal(top[0].level, levelOf(600, 500));
  assert.equal(top[0].gold, 800);

  eco.close();
  const reopened = new EconomyStore({ dataDir: dir, config: cfg, now: () => now });
  assert.equal(reopened.getUser(g, u1).gold, 800);
  reopened.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('الحساب الافتراضي نظيف', () => {
  const u = defaultUser();
  assert.equal(u.gold, 0);
  assert.equal(u.shieldUntil, 0);
});
