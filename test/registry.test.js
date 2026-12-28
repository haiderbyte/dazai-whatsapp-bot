/**
 * ملف: test/registry.test.js
 * اختبارات سجل الأوامر وقوائم الأزرار: لا تكرار، وحدود واتساب، والصلاحيات في القوائم،
 *         وقائمة الأوامر الكاملة (.الأوامر / .قائمة).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import { mainMenuSections, categorySections, buildFullMenu } from '../src/plugins/general.js';
import { normalizeToggle } from '../src/plugins/ai.js';

test('سجل الأوامر يُبنى بلا تكرار', () => {
  const reg = buildRegistry();
  assert.ok(reg.list.length >= 60);
  assert.equal(reg.findByName('عمل').id, 'work');
  assert.equal(reg.findByName('جريمة').id, 'crime');
  assert.equal(reg.findByName('منع الروابط').id, 'antilink');
  assert.equal(reg.findById('edit').id, 'edit');
  assert.equal(reg.findByName('أمر غير موجود'), null);
  for (const c of reg.list) {
    assert.ok(c.description && c.description.length > 0, `وصف ناقص: ${c.id}`);
    assert.ok(c.category);
  }
});

test('تطابق الأوامر مع المرادفات والهمزات والأسماء المركبة', () => {
  const reg = buildRegistry();
  assert.equal(reg.findByName('اوامر').id, 'menu');
  assert.equal(reg.findByName('الأوامر').id, 'menu');
  assert.equal(reg.resolveCommandText('اوامر').command.id, 'menu');
  assert.equal(reg.resolveCommandText('اعاده تشغيل').command.id, 'restart');
  assert.equal(reg.resolveCommandText('منع الروابط تشغيل').command.id, 'antilink');
  assert.equal(reg.resolveCommandText('منع الروابط تشغيل').rest, 'تشغيل');
  assert.equal(reg.resolveCommandText('اسم_عشوائي').command.id, 'randomName');
  assert.equal(reg.resolveCommandText('كتم رقم 967700000001').command.id, 'muteNum');
  assert.equal(reg.resolveCommandText('تسريع').command.id, 'ping');
  assert.equal(reg.resolveCommandText('منع الحذف').command.id, 'revealDeleted');
  assert.equal(reg.resolveCommandText('مخفي').command.id, 'hideTag');
  assert.equal(reg.resolveCommandText('منشن').command.id, 'tagAll');
  assert.equal(reg.resolveCommandText('الحالات').command.id, 'statuses');
  assert.equal(reg.resolveCommandText('تفاعل الحالات').command.id, 'statusReact');
  assert.equal(reg.resolveCommandText('متصل').command.id, 'connected');
  assert.equal(reg.resolveCommandText('ذكرني 10 دقائق شيء').command.id, 'remind');
  assert.equal(reg.resolveCommandText('البادئة').command.id, 'prefix');
  assert.equal(reg.resolveCommandText('رسايل').command.id, 'messages');
  assert.equal(reg.resolveCommandText('سرفر').command.id, 'server');
  assert.equal(reg.resolveCommandText('اعدادات').command.id, 'settings');
});

test('قوائم الأزرار لا تتجاوز حدود واتساب وتحترم الصلاحيات', () => {
  const reg = buildRegistry();
  const sections = mainMenuSections({ isGroup: true, isAdmin: true, isOwner: false });
  const total = sections.reduce((n, s) => n + s.rows.length, 0);
  assert.ok(total <= 10);
  const ids = sections.flatMap((s) => s.rows.map((r) => r.id));
  assert.ok(ids.includes('menu:economy'));
  assert.ok(ids.includes('menu:general'));
  assert.ok(ids.includes('menu:gmenu'));
  assert.ok(!ids.includes('menu:owner'));
  for (const id of ids) assert.match(id, /^[a-zA-Z0-9_:.-]+$/);

  const memberMenu = mainMenuSections({ isGroup: true, isAdmin: false, isOwner: false });
  const memberIds = memberMenu.flatMap((s) => s.rows.map((r) => r.id));
  assert.ok(!memberIds.includes('menu:admin'));
  assert.ok(!memberIds.includes('menu:owner'));

  const ownerMenu = mainMenuSections({ isGroup: false, isAdmin: false, isOwner: true });
  const ownerIds = ownerMenu.flatMap((s) => s.rows.map((r) => r.id));
  assert.ok(ownerIds.includes('menu:owner'));

  const fun = categorySections(reg, 'fun');
  assert.ok(fun[0].rows.length <= 10);
  const admin = categorySections(reg, 'admin', { isOwner: true, isGroup: true });
  assert.ok(admin.length >= 1 && admin[0].rows.length <= 10);
});

test('أوامر المالك لا تظهر في قوائم غير المالك', () => {
  const reg = buildRegistry();
  const ownerCmds = reg.list.filter((c) => c.ownerOnly);
  assert.ok(ownerCmds.length >= 6);
  const nonOwnerView = categorySections(reg, 'owner', { isOwner: false });
  assert.equal(nonOwnerView.length, 0);
  const ownerView = categorySections(reg, 'owner', { isOwner: true });
  assert.ok(ownerView[0].rows.length > 0);
  for (const id of ownerView[0].rows.map((r) => r.id)) assert.match(id, /^[a-zA-Z0-9_:.-]+$/);
});

test('قائمة الأوامر الكاملة: كل الأوامر بإيموجي وأقسام وتحترم الصلاحيات', () => {
  const reg = buildRegistry();
  const ownerChunks = buildFullMenu(reg, { isOwner: true, isGroup: true, isAdmin: true });
  const ownerText = ownerChunks.join('\n');
  for (const c of reg.list) {
    assert.ok(ownerText.includes(`.${String(c.name).replace(/_/g, ' ')}`), `أمر ناقص في القائمة: ${c.name}`);
  }
  assert.ok(ownerChunks.every((ch) => ch.length <= 2800));
  assert.ok(ownerText.includes('المطور'));
  assert.ok(ownerText.includes('الألعاب'));
  assert.ok(ownerText.includes('الأدوات'));
  assert.ok(ownerText.includes('╭━━┃ 👑 ✦ *DAZAI ASSISTANT* ✦'));
  assert.ok(ownerText.includes('╭───'));
  assert.ok(ownerText.includes('〖 *'));
  assert.ok(ownerText.includes('✦ `.'));
  assert.ok(ownerText.includes('➪'));
  assert.ok(ownerText.includes('التوقيت:'));
  assert.ok(ownerText.includes('وقت الاستجابة:'));
  assert.ok(ownerText.includes('سرعة الاستجابة:'));
  assert.ok(ownerChunks.length >= 1);

  const memberText = buildFullMenu(reg, { isOwner: false, isGroup: true, isAdmin: false }).join('\n');
  // «.المطور» صار متاحًا للجميع، لكن أوامر التحكم تبقى للمالك فقط
  assert.ok(memberText.includes('.المطور'));
  assert.ok(!memberText.includes('.قائمه المحظورين'));
  assert.ok(!memberText.includes('.اعدادات'));
});

test('قراءة كلمات التشغيل', () => {
  assert.equal(normalizeToggle('تشغيل'), true);
  assert.equal(normalizeToggle('إيقاف'), false);
  assert.equal(normalizeToggle('off'), false);
  assert.equal(normalizeToggle('شيء آخر'), null);
});
