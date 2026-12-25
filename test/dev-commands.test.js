/**
 * ملف: test/dev-commands.test.js
 * اختبارات 1.9.1: أمر «.اوامر المطور» (ومرادفاته) للمالك فقط، ويعرض كل
 *         أوامر المالك/المطوّر بإيموجي وشرح مختصر داخل إطار البوت.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import { listOwnerCommands } from '../src/plugins/dev-commands.js';
import { COMMAND_EMOJIS } from '../src/data/command-meta.js';

test('أمر .اوامر المطور مسجّل ومحمي للمالك فقط ويقبل صيغه الثلاث', () => {
  const reg = buildRegistry();
  const cmd = reg.findById('devCommands');
  assert.ok(cmd);
  assert.equal(cmd.ownerOnly, true);
  assert.equal(cmd.category, 'owner');
  for (const text of ['اوامر مطور', 'اوامر_المطور', 'اوامر المطور']) {
    const resolved = reg.resolveCommandText(text);
    assert.equal(resolved?.command.id, 'devCommands', `الصيغة فشلت: ${text}`);
  }
  // .اوامر وحده يبقى قائمة الأوامر العامة
  assert.equal(reg.resolveCommandText('اوامر').command.id, 'menu');
  assert.equal(reg.resolveCommandText('قائمة').command.id, 'menu');
  // .المطور يبقى بطاقة المطوّر العامة
  assert.equal(reg.resolveCommandText('المطور').command.id, 'developer');
});

test('listOwnerCommands يجمع أوامر المالك والمطوّر فقط ومرتبة', () => {
  const reg = buildRegistry();
  const list = listOwnerCommands(reg);
  const ids = list.map((c) => c.id);
  for (const id of ['devCommands', 'settings', 'update', 'restart', 'personality', 'saveImage', 'deleteImage', 'developer']) {
    assert.ok(ids.includes(id), `أمر ناقص من القائمة: ${id}`);
  }
  assert.ok(!ids.includes('menu'));
  assert.ok(!ids.includes('ask'));
  assert.ok(list.every((c) => c.ownerOnly || c.category === 'owner' || c.id === 'developer'));
  const names = list.map((c) => c.name);
  const sorted = [...names].sort((a, b) => a.localeCompare(b, 'ar'));
  assert.deepEqual(names, sorted);
});

test('تشغيل .اوامر المطور يعرض كل الأوامر بإيموجي ووصف داخل إطار', async () => {
  const reg = buildRegistry();
  const cmd = reg.findById('devCommands');
  const calls = [];
  const ctx = {
    cfg: { prefixes: ['.'], botName: 'دزاري' },
    isOwner: true,
    registry: reg,
    args: [],
    rest: '',
    panel: async (title, lines, opts) => {
      calls.push({ title, lines, opts });
      return { title, lines };
    },
    reply: async (text) => calls.push({ text })
  };
  await cmd.run(ctx);
  assert.equal(calls.length, 1);
  const { title, lines } = calls[0];
  assert.ok(title.includes('أوامر المطوّر'));
  const expected = listOwnerCommands(reg);
  const joined = lines.join('\n');
  for (const c of expected) {
    const displayName = String(c.name).replace(/_/g, ' ');
    assert.ok(joined.includes(`.${displayName}`), `الأمر غير ظاهر: ${c.name}`);
    assert.ok(joined.includes(String(c.description).slice(0, 25)), `الوصف غير ظاهر: ${c.name}`);
    assert.ok(joined.includes(COMMAND_EMOJIS[c.id] || '👑'), `الإيموجي غير ظاهر: ${c.id}`);
  }
});
