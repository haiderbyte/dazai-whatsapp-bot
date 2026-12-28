/**
 * ملف: test/menu-coverage-11027.test.js
 * 1.10.27 (طلب المالك): كل أمر في سجل الأوامر يظهر في القائمة أو قوائم الأقسام،
 * ولكل أمر إيموجي مميز — لا أمر مخفي ولا قسم خارج القوائم.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import {
  mainMenuSections,
  MENU_CATEGORIES,
  groupAdminCommands,
  groupMemberCommands,
  categorySections,
  buildFullMenu
} from '../src/plugins/general.js';
import { COMMAND_EMOJIS, CATEGORY_ORDER } from '../src/data/command-meta.js';

test('1.10.27: كل الأقسام لها زر في القائمة الرئيسية أو قائمة المجموعات', () => {
  const sections = mainMenuSections({ isGroup: true, isAdmin: true, isOwner: true });
  const rows = sections.flatMap((s) => s.rows);
  const ids = rows.map((r) => r.id);
  assert.ok(rows.length <= 10, `صفوف القائمة أكثر من 10: ${rows.length}`);
  for (const key of MENU_CATEGORIES) {
    assert.ok(ids.includes(`menu:${key}`), `قسم بلا زر في القائمة: ${key}`);
  }
  // admin وmember يظهران في زر «أوامر المجموعات»
  assert.ok(ids.includes('menu:gmenu'));
  for (const key of CATEGORY_ORDER) {
    const covered =
      MENU_CATEGORIES.includes(key) || key === 'admin' || key === 'member';
    assert.ok(covered, `قسم غير مغطى في أي قائمة: ${key}`);
  }
});

test('1.10.27: كل أمر في السجل يظهر في قائمة قسمه (أو قوائم المجموعات) وفي النص الكامل', () => {
  const reg = buildRegistry();
  const perms = { isOwner: true, isGroup: true, isAdmin: true };
  const full = buildFullMenu(reg, perms).join('\n');
  const groupAdminIds = new Set(groupAdminCommands(reg).map((c) => c.id));
  const groupMemberIds = new Set(groupMemberCommands(reg).map((c) => c.id));

  for (const cmd of reg.list) {
    const name = String(cmd.name).replace(/_/g, ' ');
    assert.ok(full.includes(`.${name}`), `أمر ناقص في النص الكامل: ${cmd.name}`);
    assert.ok(!cmd.hidden, `أمر مخفي عن القائمة: ${cmd.id}`);
    assert.ok(COMMAND_EMOJIS[cmd.id], `أمر بلا إيموجي مميز: ${cmd.id}`);

    let listed = false;
    if (MENU_CATEGORIES.includes(cmd.category)) {
      // ابحث في كل صفحات القسم
      for (let page = 1; page <= 20 && !listed; page += 1) {
        const secs = categorySections(reg, cmd.category, { ...perms, page });
        if (!secs.length) break;
        const pageIds = secs[0].rows.map((r) => r.id);
        if (pageIds.includes(`cmd:${cmd.id}`)) listed = true;
        const more = secs.flatMap((s) => s.rows).some((r) => /^menu:.*:\d+$/.test(r.id));
        if (!more) break;
      }
    }
    if (!listed && (cmd.category === 'admin' || cmd.category === 'member' || cmd.groupOnly)) {
      listed = groupAdminIds.has(cmd.id) || groupMemberIds.has(cmd.id);
    }
    assert.ok(listed, `أمر غير معروض في أي قائمة أقسام: ${cmd.id} (${cmd.category})`);
  }
});

test('1.10.27: لا أمر بلا إيموجي في السجل', () => {
  const reg = buildRegistry();
  const missing = reg.list.filter((c) => !COMMAND_EMOJIS[c.id]).map((c) => c.id);
  assert.deepEqual(missing, []);
});
