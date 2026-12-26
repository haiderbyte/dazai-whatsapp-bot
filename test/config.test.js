import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deepMerge, validateConfig, redactConfig } from '../src/config.js';

test('دمج الإعدادات المتداخل', () => {
  const out = deepMerge({ a: { b: 1, c: 2 }, x: 1 }, { a: { c: 9 } });
  assert.deepEqual(out, { a: { b: 1, c: 9 }, x: 1 });
});

test('تصحيح القيم الخطرة والافتراضية', () => {
  const cfg = validateConfig({
    botName: 'دزاي',
    prefixes: [],
    owners: ['+967 700 000 001', 'abc', '123'],
    ai: { enabled: true, baseUrl: 'https://example.com/', temperature: 99, maxTokens: 999999, timeoutMs: 1 },
    economy: { shieldCost: -5, minTransfer: 0, xpPerLevel: 1 },
    groups: { defaults: { antilinkAction: 'destroy', warnsToKick: 100 } },
    limits: { commandPerMinute: 0, minSendIntervalMs: -50 },
    dashboard: { port: 99999 }
  });
  assert.deepEqual(cfg.prefixes, ['.', '!', '/']);
  assert.deepEqual(cfg.owners, ['967700000001']);
  assert.equal(cfg.ai.baseUrl, 'https://example.com');
  assert.equal(cfg.ai.temperature, 1.5);
  assert.equal(cfg.ai.maxTokens, 4000);
  assert.equal(cfg.ai.timeoutMs, 3000);
  assert.equal(cfg.economy.shieldCost, 0);
  assert.equal(cfg.economy.minTransfer, 1);
  assert.equal(cfg.economy.xpPerLevel, 50);
  assert.equal(cfg.groups.defaults.antilinkAction, 'delete');
  assert.equal(cfg.groups.defaults.warnsToKick, 10);
  assert.equal(cfg.limits.commandPerMinute, 1);
  assert.equal(cfg.limits.minSendIntervalMs, 0);
  assert.equal(cfg.dashboard.port, 65535);
});

test('رفض رابط ذكاء غير آمن', () => {
  assert.throws(() => validateConfig({ ai: { baseUrl: 'http://localhost:1234' } }));
});

test('إخفاء الأسرار عند العرض', () => {
  const cfg = { ai: { apiKey: 'secret' }, dashboard: { token: 'tok' }, botName: 'x' };
  const r = redactConfig(cfg);
  assert.equal(r.ai.apiKey, '••••');
  assert.equal(r.dashboard.token, '••••');
});

test('المزوّدات الاحتياطية: تبقى الترجمة والصوت فقط وتُزال المعرّفات المتوقفة', () => {
  const cfg = validateConfig({
    ai: { baseUrl: 'https://example.com' },
    providers: {
      timeoutMs: 1,
      maxAttempts: 99,
      chat: ['starlight-gemini', 5, ' '],
      translate: ['lolhuman-translate', 'google-free'],
      tts: ['google-tts'],
      keys: { lolhuman: 'x' }
    }
  });
  assert.equal(cfg.providers.enabled, true);
  assert.equal(cfg.providers.timeoutMs, 3000);
  assert.equal(cfg.providers.maxAttempts, 10);
  assert.deepEqual(cfg.providers.chat, []);
  assert.deepEqual(cfg.providers.translate, ['google-free']);
  assert.deepEqual(cfg.providers.tts, ['google-tts']);
  assert.equal(cfg.providers.keys, undefined);
  assert.equal(cfg.statusReact, false);
  assert.equal(cfg.readReceipts, false);
});

test('إعداد صورة القائمة: افتراضي assets/menu.jpg وقيمته الفارغة تعطّله', () => {
  const def = validateConfig({ ai: { baseUrl: 'https://example.com' } });
  assert.equal(def.menuImage, 'assets/menu.jpg');
  const custom = validateConfig({ ai: { baseUrl: 'https://example.com' }, menuImage: '  img/header.png  ' });
  assert.equal(custom.menuImage, 'img/header.png');
  const off = validateConfig({ ai: { baseUrl: 'https://example.com' }, menuImage: '' });
  assert.equal(off.menuImage, '');
});

test('المالك الافتراضي 967778668253 والقراءة العربية تتحول للتخزين اللاتيني', () => {
  const def = validateConfig({ ai: { baseUrl: 'https://example.com' } });
  assert.deepEqual(def.owners, ['967778668253']);

  const mixed = validateConfig({
    ai: { baseUrl: 'https://example.com' },
    owners: [
      '+٩٦٧ ٧٧٨ ٦٦٨ ٢٥٣',
      '٠٠٩٦٧٧٧٨٦٦٨٢٥٣',
      ' 967778668253 ',
      '967778668253:12@s.whatsapp.net'
    ]
  });
  assert.deepEqual(mixed.owners, ['967778668253']);

  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const example = JSON.parse(fs.readFileSync(path.join(root, 'config', 'config.example.json'), 'utf8'));
  assert.deepEqual(example.owners, ['967778668253']);
  assert.ok(example.owners.every((o) => /^[0-9]+$/.test(o)), 'المالكون يُخزَّنون أرقامًا لاتينية فقط');
});
