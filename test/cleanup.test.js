/**
 * ملف: test/cleanup.test.js
 * اختبارات 1.10.24: أمر «.تنظيف» (للمالك فقط) والتنظيف التلقائي —
 * يحذف الملفات المؤقتة (session/tmp، tmp/، ذاكرة التحميلات والملصقات
 * وصورة القائمة، صور العرض مرة واحدة التلقائية) ويحفظ الجلسة والإعدادات.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  cleanupBotTemp,
  startAutoCleanup,
  formatCleanupBytes,
  isCleanupTarget,
  isProtectedPath,
  MANUAL_CACHE_AGE_MS,
  AUTO_CLEAN_MAX_AGE_MS
} from '../src/lib/cleanup.js';
import { cleanupCommand } from '../src/plugins/cleanup.js';
import { buildRegistry } from '../src/commands/index.js';
import { ImageStore } from '../src/data/images.js';

const HOUR = 60 * 60 * 1000;

function makeRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'dazai-cleanup-'));
}

function put(root, rel, content = 'x', ageMs = 0, now = Date.now()) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  const when = new Date(now - ageMs);
  fs.utimesSync(full, when, when);
  return full;
}

test('1.10.24: أمر .تنظيف مسجل بمرادفاته وللمالك فقط', () => {
  const reg = buildRegistry();
  assert.equal(reg.findByName('تنظيف').id, 'cleanup');
  assert.equal(reg.findByName('نظف').id, 'cleanup');
  assert.equal(reg.findByName('مسح').id, 'cleanup');
  assert.equal(reg.findByName('clean').id, 'cleanup');
  assert.equal(reg.findById('cleanup').ownerOnly, true);
  assert.equal(reg.findById('cleanup').category, 'owner');
});

test('1.10.24: التنظيف اليدوي يحذف المؤقتات ويحفظ الجلسة والبيانات الدائمة', () => {
  const root = makeRoot();
  const now = Date.now();
  // محمي: جلسة وإعدادات
  put(root, 'session/baileys.db', 'SECRET-DB', 10 * HOUR, now);
  put(root, 'session/baileys/creds.json', 'SECRET-CREDS', 10 * HOUR, now);
  put(root, 'config/config.json', '{}', 10 * HOUR, now);
  // مؤقتات (تُحذف في الوضع اليدوي حتى لو حديثة)
  put(root, 'session/tmp/a.bin', '1234567890', 1 * HOUR, now);
  put(root, 'tmp/fresh.mp4', 'x'.repeat(500), 0, now);
  put(root, 'tmp/nested/old.dat', 'abc', 5 * HOUR, now);
  // ذاكرة مؤقتة: الأقدم من 3 ساعات فقط
  put(root, 'session/menu-image/old.jpg', 'img', 5 * HOUR, now);
  put(root, 'session/menu-image/new.jpg', 'img2', 10 * 60 * 1000, now);
  put(root, 'session/downloads/old.mp4', 'dl', 4 * HOUR, now);
  put(root, 'session/cache/fresh.tmp', 'c', 30 * 60 * 1000, now);
  // ملف مؤقت يتيم في جذر session
  put(root, 'session/old.tmp', 'tmp', 4 * HOUR, now);
  put(root, 'session/keep.txt', 'keep', 10 * HOUR, now);

  const res = cleanupBotTemp({ root, now, maxAgeMs: 0, cacheAgeMs: MANUAL_CACHE_AGE_MS });
  // المحذوف: session/tmp/a.bin، tmp/fresh.mp4، tmp/nested/old.dat، old.jpg، old.mp4، old.tmp = 6
  assert.equal(res.files, 6);
  assert.equal(res.errors, 0);
  assert.equal(res.bytes, 10 + 500 + 3 + 3 + 2 + 3);

  // المحمي باقٍ
  assert.equal(fs.readFileSync(path.join(root, 'session/baileys.db'), 'utf8'), 'SECRET-DB');
  assert.equal(fs.readFileSync(path.join(root, 'session/baileys/creds.json'), 'utf8'), 'SECRET-CREDS');
  assert.ok(fs.existsSync(path.join(root, 'config/config.json')));
  // المؤقتات المحذوفة
  assert.equal(fs.existsSync(path.join(root, 'session/tmp/a.bin')), false);
  assert.equal(fs.existsSync(path.join(root, 'tmp/fresh.mp4')), false);
  assert.equal(fs.existsSync(path.join(root, 'tmp/nested/old.dat')), false);
  assert.equal(fs.existsSync(path.join(root, 'session/menu-image/old.jpg')), false);
  assert.equal(fs.existsSync(path.join(root, 'session/downloads/old.mp4')), false);
  assert.equal(fs.existsSync(path.join(root, 'session/old.tmp')), false);
  // الحديث في الذاكرة المؤقتة باقٍ
  assert.ok(fs.existsSync(path.join(root, 'session/menu-image/new.jpg')));
  assert.ok(fs.existsSync(path.join(root, 'session/cache/fresh.tmp')));
  assert.ok(fs.existsSync(path.join(root, 'session/keep.txt')));
});

test('1.10.24: التنظيف التلقائي يحذف الأقدم من 24 ساعة فقط', () => {
  const root = makeRoot();
  const now = Date.now();
  put(root, 'tmp/old.bin', 'old', 30 * HOUR, now);
  put(root, 'tmp/new.bin', 'new', 2 * HOUR, now);
  put(root, 'session/tmp/old.raw', 'oof', 25 * HOUR, now);
  put(root, 'session/tmp/new.raw', 'oof', 1 * HOUR, now);
  put(root, 'session/menu-image/old.jpg', 'img', 25 * HOUR, now);
  put(root, 'session/menu-image/new.jpg', 'img', 3 * HOUR, now);
  put(root, 'session/baileys.db', 'SECRET', 100 * HOUR, now);

  const res = cleanupBotTemp({ root, now, maxAgeMs: AUTO_CLEAN_MAX_AGE_MS, cacheAgeMs: AUTO_CLEAN_MAX_AGE_MS });
  assert.equal(res.files, 3);
  assert.equal(fs.existsSync(path.join(root, 'tmp/old.bin')), false);
  assert.ok(fs.existsSync(path.join(root, 'tmp/new.bin')));
  assert.equal(fs.existsSync(path.join(root, 'session/tmp/old.raw')), false);
  assert.ok(fs.existsSync(path.join(root, 'session/tmp/new.raw')));
  assert.equal(fs.existsSync(path.join(root, 'session/menu-image/old.jpg')), false);
  assert.ok(fs.existsSync(path.join(root, 'session/menu-image/new.jpg')));
  assert.equal(fs.readFileSync(path.join(root, 'session/baileys.db'), 'utf8'), 'SECRET');
});

test('1.10.24: صور العرض مرة واحدة التلقائية القديمة تُحذف والمحفوظة يدويًا تبقى', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dazai-cleanup-data-'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dazai-cleanup-root-'));
  const store = new ImageStore({ dataDir });
  const now = Date.now();
  store.save('قديمة', Buffer.alloc(40, 1), { auto: true, now: now - 10 * HOUR });
  store.save('حديثة', Buffer.alloc(20, 2), { auto: true, now: now - 10 * 60 * 1000 });
  store.save('محفوظة', Buffer.alloc(30, 3), { auto: false, now: now - 10 * HOUR });
  store.flush();

  const res = cleanupBotTemp({ root, now, maxAgeMs: 0, cacheAgeMs: MANUAL_CACHE_AGE_MS, images: store });
  assert.equal(res.areas.viewOnceAuto.files, 1);
  assert.equal(res.areas.viewOnceAuto.bytes, 40);
  assert.equal(store.get('قديمة'), null);
  assert.ok(store.get('حديثة'));
  assert.ok(store.get('محفوظة'));
  store.close();
});

test('1.10.24: مسارات التنظيف والحماية', () => {
  const root = '/srv/dazai';
  assert.equal(isCleanupTarget(root, '/srv/dazai/tmp/a.bin'), true);
  assert.equal(isCleanupTarget(root, '/srv/dazai/session/tmp/a.bin'), true);
  assert.equal(isCleanupTarget(root, '/srv/dazai/session/cache/a.bin'), true);
  assert.equal(isCleanupTarget(root, '/srv/dazai/session/baileys.db'), false);
  assert.equal(isCleanupTarget(root, '/srv/dazai/config/config.json'), false);
  assert.equal(isCleanupTarget(root, '/srv/dazai/src/index.js'), false);
  assert.equal(isCleanupTarget(root, '/etc/passwd'), false);
  assert.equal(isProtectedPath(root, '/srv/dazai/session/baileys.db'), true);
  assert.equal(isProtectedPath(root, '/srv/dazai/tmp/creds.json'), true);
});

test('1.10.24: الأمر يرد بعدد الملفات والمساحة المحررة', async () => {
  const root = makeRoot();
  put(root, 'tmp/a.bin', 'x'.repeat(2048), 0);
  put(root, 'session/baileys.db', 'SECRET', 0);
  const replies = [];
  const ctx = {
    root,
    now: () => Date.now(),
    reply: async (text) => {
      replies.push(text);
      return null;
    }
  };
  await cleanupCommand.run(ctx);
  assert.equal(replies.length, 1);
  assert.match(replies[0], /1/);
  assert.match(replies[0], /KB/);
  assert.ok(fs.existsSync(path.join(root, 'session/baileys.db')));
  assert.equal(fs.existsSync(path.join(root, 'tmp/a.bin')), false);

  await cleanupCommand.run(ctx);
  assert.match(replies[1], /ما فيه ملفات مؤقتة/);
});

test('1.10.24: التنظيف التلقائي يبدأ بعد التشغيل وكل فترة ويتوقف بالدالة', () => {
  const root = makeRoot();
  const now = Date.now();
  put(root, 'tmp/old.bin', 'old', 30 * HOUR, now);
  const calls = { setTimeout: [], setInterval: [], cleared: 0 };
  const timers = {
    setTimeout: (fn, ms) => {
      calls.setTimeout.push({ fn, ms });
      return { id: 1 };
    },
    clearTimeout: () => {
      calls.cleared += 1;
    },
    setInterval: (fn, ms) => {
      calls.setInterval.push({ fn, ms });
      return { id: 2 };
    },
    clearInterval: () => {
      calls.cleared += 1;
    }
  };
  const stop = startAutoCleanup({ root, cfg: { enabled: true, intervalHours: 6, maxAgeHours: 24 }, timers });
  assert.equal(calls.setTimeout.length, 1);
  // تشغيل مؤقت البدء (يحاكي مرور 15 ثانية)
  calls.setTimeout[0].fn();
  assert.equal(calls.setInterval.length, 1);
  assert.equal(calls.setInterval[0].ms, 6 * HOUR);
  assert.equal(fs.existsSync(path.join(root, 'tmp/old.bin')), false);
  stop();
  assert.equal(calls.cleared, 2);

  // معطّل: لا مؤقتات
  const before = calls.setTimeout.length;
  const stop2 = startAutoCleanup({ root, cfg: { enabled: false }, timers });
  assert.equal(calls.setTimeout.length, before);
  stop2();
});

test('1.10.24: تنسيق الأحجام', () => {
  assert.equal(formatCleanupBytes(0), '0 B');
  assert.equal(formatCleanupBytes(512), '512 B');
  assert.equal(formatCleanupBytes(2048), '2 KB');
  assert.equal(formatCleanupBytes(5 * 1024 * 1024), '5 MB');
});
