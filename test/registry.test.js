import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import { mainMenuSections, categorySections } from '../src/plugins/general.js';
import { normalizeToggle } from '../src/plugins/ai.js';

test('سجل الأوامر يُبنى بلا تكرار', () => {
  const reg = buildRegistry();
  assert.ok(reg.list.length >= 20);
  assert.equal(reg.findByName('عمل').id, 'work');
  assert.equal(reg.findByName('جريمة').id, 'crime');
  assert.equal(reg.findByName('منع الروابط').id, 'antilink');
  assert.equal(reg.findById('edit').id, 'edit');
  assert.equal(reg.findByName('أمر غير موجود'), null);
  // كل الأوامر لها وصف
  for (const c of reg.list) {
    assert.ok(c.description && c.description.length > 0, `وصف ناقص: ${c.id}`);
    assert.ok(c.category);
  }
});

test('قوائم الأزرار لا تتجاوز حدود واتساب', () => {
  const reg = buildRegistry();
  const sections = mainMenuSections({ isGroup: true, isAdmin: false });
  const total = sections.reduce((n, s) => n + s.rows.length, 0);
  assert.ok(total <= 10);
  const ids = sections.flatMap((s) => s.rows.map((r) => r.id));
  assert.ok(ids.includes('menu:economy'));
  assert.ok(ids.includes('menu:admin'));
  // كل معرف صالح
  for (const id of ids) assert.match(id, /^[a-zA-Z0-9_:.-]+$/);

  const economy = categorySections(reg, 'economy');
  assert.ok(economy[0].rows.length <= 10);

  const privateMenu = mainMenuSections({ isGroup: false, isAdmin: false });
  const privateIds = privateMenu.flatMap((s) => s.rows.map((r) => r.id));
  assert.ok(!privateIds.includes('menu:admin'));
});

test('قراءة كلمات التشغيل', () => {
  assert.equal(normalizeToggle('تشغيل'), true);
  assert.equal(normalizeToggle('إيقاف'), false);
  assert.equal(normalizeToggle('off'), false);
  assert.equal(normalizeToggle('شيء آخر'), null);
});
