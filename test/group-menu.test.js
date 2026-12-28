/**
 * ملف: test/group-menu.test.js
 * اختبارات 1.10.13: زر «أوامر المجموعات» وقسماه (للمشرفين وللأعضاء العاديين)
 * مع قوائم الأوامر وشرح كل أمر، وأمر .اوامر_المجموعات.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import {
  mainMenuSections,
  groupAdminCommands,
  groupMemberCommands,
  groupMenuSections,
  groupCategorySections,
  buildGroupCategoryText,
  parseMenuArg,
  generalCommands
} from '../src/plugins/general.js';

const registry = buildRegistry();

test('mainMenuSections يضيف زر «أوامر المجموعات» ولا يتجاوز 10 أزرار', () => {
  const sections = mainMenuSections({ isGroup: true, isAdmin: true, isOwner: true });
  const rows = sections.flatMap((s) => s.rows || []);
  assert.ok(rows.some((r) => r.id === 'menu:gmenu'));
  assert.ok(rows.length <= 10, `صفوف كثيرة: ${rows.length}`);
  const ids = rows.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  // في مجموعة مع المالك: 8 أقسام + زر المجموعات = 9، فيبقى صف سريع واحد
  assert.ok(rows.some((r) => r.id === 'menu:text'));

  const privateOwner = mainMenuSections({ isGroup: false, isAdmin: false, isOwner: true }).flatMap((s) => s.rows);
  assert.ok(privateOwner.some((r) => r.id === 'cmd:profile'));
  assert.ok(privateOwner.length <= 10);

  const member = mainMenuSections({ isGroup: true, isAdmin: false, isOwner: false }).flatMap((s) => s.rows);
  assert.ok(member.some((r) => r.id === 'menu:gmenu'));
  assert.ok(member.some((r) => r.id === 'cmd:profile'));
  assert.ok(member.length <= 10);
});

test('parseMenuArg يفهم gmenu وgadmin وgmember والصفحات ومشرفين/اعضاء', () => {
  assert.equal(parseMenuArg('gmenu').mode, 'groupHome');
  assert.deepEqual(parseMenuArg('gadmin'), { mode: 'groupCategory', category: 'group_admin', page: 1 });
  assert.deepEqual(parseMenuArg('gmember:2'), { mode: 'groupCategory', category: 'group_member', page: 2 });
  assert.equal(parseMenuArg('مشرفين').category, 'group_admin');
  assert.equal(parseMenuArg('اعضاء').category, 'group_member');
});

test('سجل الأوامر يميّز «اوامر المجموعات» عن «اوامر»', () => {
  const resolved = registry.resolveCommandText('اوامر المجموعات مشرفين');
  assert.equal(resolved.command.id, 'groupMenu');
  assert.equal(resolved.rest, 'مشرفين');
  assert.equal(registry.resolveCommandText('اوامر').command.id, 'menu');
});

test('groupAdminCommands = أوامر admin المحمية فقط، وgroupMemberCommands = أوامر المجموعة لأي عضو', () => {
  const admin = groupAdminCommands(registry);
  assert.ok(admin.length >= 15);
  assert.ok(admin.every((c) => c.category === 'admin' && (c.adminOnly || c.ownerOnly)));
  assert.ok(admin.some((c) => c.id === 'kick'));

  const member = groupMemberCommands(registry);
  assert.ok(member.length >= 3);
  assert.ok(member.every((c) => (c.groupOnly || c.category === 'member') && !c.adminOnly && !c.ownerOnly));
  assert.ok(member.some((c) => c.id === 'staff'));
  assert.ok(member.some((c) => c.id === 'steal'));
  const adminIds = new Set(admin.map((c) => c.id));
  assert.ok(member.every((c) => !adminIds.has(c.id)));
});

test('groupCategorySections تبني قائمة أوامر القسم مع شرح كل أمر وترقيم الصفحات', () => {
  const adminSections = groupCategorySections(registry, 'group_admin', { page: 1, prefix: '.' });
  assert.ok(adminSections.length >= 2);
  const first = adminSections[0];
  assert.ok(first.rows.length > 0 && first.rows.length <= 8);
  assert.ok(first.rows.every((r) => r.id.startsWith('cmd:') && r.description));
  const nav = adminSections.at(-1).rows.map((r) => r.id);
  assert.ok(nav.includes('menu:gmenu'));
  assert.ok(nav.some((id) => id.startsWith('menu:gadmin:')));

  const text = buildGroupCategoryText(registry, 'group_member', { prefix: '.' });
  assert.ok(text.includes('أوامر الأعضاء'));
  assert.ok(text.includes('➪'));
});

test('groupMenuSections تعرض قسمين: أوامر المشرفين وأوامر الأعضاء', () => {
  const sections = groupMenuSections('.');
  const rows = sections.flatMap((s) => s.rows || []);
  assert.equal(rows.length, 2);
  assert.ok(rows.some((r) => r.id === 'menu:gadmin'));
  assert.ok(rows.some((r) => r.id === 'menu:gmember'));
  assert.ok(rows.every((r) => r.description));
});

test('أمر .اوامر_المجموعات يعرض قائمة القسمين، و«مشرفين» يعرض أوامر المشرفين', async () => {
  const cmd = generalCommands.find((c) => c.id === 'groupMenu');
  assert.ok(cmd);
  const lists = [];
  const ctx = {
    jid: 'g@g.us',
    isGroup: true,
    isOwner: true,
    isAdmin: true,
    cfg: { botName: 'دزاري', prefixes: ['.'] },
    registry,
    rest: '',
    now: () => Date.now(),
    receivedAt: Date.now(),
    reply: async () => {},
    replyMenuList: async (spec, fallback) => lists.push({ spec, fallback })
  };
  await cmd.run(ctx);
  assert.equal(lists.length, 1);
  const rows = lists[0].spec.sections.flatMap((s) => s.rows);
  assert.ok(rows.some((r) => r.id === 'menu:gadmin'));
  assert.ok(rows.some((r) => r.id === 'menu:gmember'));

  ctx.rest = 'مشرفين';
  await cmd.run(ctx);
  assert.equal(lists.length, 2);
  assert.equal(lists[1].spec.title, 'أوامر المشرفين');
  assert.ok(lists[1].spec.sections[0].rows.every((r) => r.id.startsWith('cmd:')));

  ctx.rest = 'اعضاء';
  await cmd.run(ctx);
  assert.equal(lists.length, 3);
  assert.equal(lists[2].spec.title, 'أوامر الأعضاء');
});

test('.قائمة gmenu يفتح قائمة أوامر المجموعات بقسمين', async () => {
  const menuCmd = generalCommands.find((c) => c.id === 'menu');
  const lists = [];
  const ctx = {
    jid: 'g@g.us',
    isGroup: true,
    isOwner: true,
    isAdmin: true,
    cfg: { prefixes: ['.'], botName: 'دزاري', timezone: 'Asia/Aden' },
    registry,
    rest: 'gmenu',
    now: () => Date.now(),
    receivedAt: Date.now(),
    reply: async () => {},
    replyMenuList: async (spec, fallback) => lists.push({ spec, fallback })
  };
  await menuCmd.run(ctx);
  assert.equal(lists.length, 1);
  const rows = lists[0].spec.sections.flatMap((s) => s.rows);
  assert.equal(rows.length, 2);
  assert.ok(rows.some((r) => r.id === 'menu:gadmin'));
  assert.ok(rows.some((r) => r.id === 'menu:gmember'));
});
