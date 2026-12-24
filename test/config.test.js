import test from 'node:test';
import assert from 'node:assert/strict';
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

test('مزوّدات الذكاء الاحتياطية: افتراضيات وتصحيح وإخفاء المفاتيح', () => {
  const cfg = validateConfig({
    ai: { baseUrl: 'https://example.com' },
    providers: { timeoutMs: 1, maxAttempts: 99, chat: ['starlight-gemini', 5, ' '], keys: { lolhuman: 'x'.repeat(300) } }
  });
  assert.equal(cfg.providers.enabled, true);
  assert.equal(cfg.providers.timeoutMs, 3000);
  assert.equal(cfg.providers.maxAttempts, 10);
  assert.deepEqual(cfg.providers.chat, ['starlight-gemini']);
  assert.ok(cfg.providers.translate.includes('google-free'));
  assert.ok(cfg.providers.download.includes('dorratz-facebook'));
  assert.equal(cfg.providers.keys.lolhuman.length, 200);

  const red = redactConfig(cfg);
  assert.equal(red.providers.keys.lolhuman, '••••');
  assert.equal(red.providers.keys.stellar, '');
});
