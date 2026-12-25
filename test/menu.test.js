/**
 * ملف: test/menu.test.js
 * اختبارات قائمة الأوامر التفاعلية: أقسامها وحدود واتساب، ترقيم الصفحات،
 *         البديل النصي، وأوامر 1.5.0 الجديدة.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import {
  mainMenuSections,
  categorySections,
  buildCategoryText,
  buildFullMenu,
  buildMenuHeader,
  buildMenuCaption,
  generalCommands,
  parseMenuArg,
  visibleCommands,
  CATEGORY_LABELS,
  MENU_CATEGORIES
} from '../src/plugins/general.js';
import { buildListContent } from '../src/lib/buttons.js';

test('قائمة الأقسام الرئيسية بحد 10 صفوف وتحترم الصلاحيات', () => {
  const ownerSections = mainMenuSections({ isGroup: true, isAdmin: true, isOwner: true });
  const ownerRows = ownerSections.flatMap((s) => s.rows);
  assert.ok(ownerRows.length <= 10, `صفوف كثيرة: ${ownerRows.length}`);
  const ids = ownerRows.map((r) => r.id);
  for (const key of ['ai', 'economy', 'fun', 'shop', 'admin', 'stickers', 'tools', 'owner']) {
    assert.ok(ids.includes(`menu:${key}`), `قسم ناقص في القائمة: ${key}`);
  }
  assert.ok(ids.includes('cmd:profile'));
  assert.ok(ids.includes('cmd:help'));

  // عضو عادي في مجموعة: بلا قسم المالك ولا قسم الإدارة
  const memberRows = mainMenuSections({ isGroup: true, isAdmin: false, isOwner: false }).flatMap((s) => s.rows);
  const memberIds = memberRows.map((r) => r.id);
  assert.ok(!memberIds.includes('menu:owner'));
  assert.ok(!memberIds.includes('menu:admin'));
  assert.ok(memberIds.includes('menu:fun'));
  assert.ok(memberRows.length <= 10);
});

test('القائمة الرئيسية تُبنى كقائمة واتساب صحيحة (IDs وحدود)', () => {
  const reg = buildRegistry();
  const sections = mainMenuSections({ isGroup: false, isOwner: true });
  const content = buildListContent({ body: 'اختر', buttonText: 'الأقسام', sections });
  const rows = content.list.sections.flatMap((s) => s.rows);
  assert.ok(rows.length <= 10);
  for (const row of rows) {
    assert.match(row.id, /^[a-zA-Z0-9_:.-]+$/);
    assert.ok(row.title.length <= 24);
    assert.ok(visibleCommands(reg, { isOwner: true }).length > 0);
  }
});

test('قائمة القسم تُقسَّم لصفحات وكل أمر بصف يُنفَّذ مباشرة', () => {
  const reg = buildRegistry();
  const sections = categorySections(reg, 'fun', { isGroup: true, isAdmin: false, isOwner: false });
  const first = sections[0];
  assert.ok(first.rows.length <= 8);
  for (const row of first.rows) assert.ok(row.id.startsWith('cmd:'));
  const aiSections = categorySections(reg, 'ai', {});
  const nav = aiSections[aiSections.length - 1];
  assert.ok(nav.rows.some((r) => r.id === 'menu:home'), 'لازم زر رجوع');
  const aiCount = visibleCommands(reg, {}).filter((c) => c.category === 'ai').length;
  if (aiCount > 8) {
    assert.ok(nav.rows.some((r) => /^menu:ai:\d+$/.test(r.id)), 'لازم زر المزيد');
  }
  const page2 = categorySections(reg, 'ai', { page: 2 });
  if (aiCount > 8) {
    assert.notEqual(page2[0].rows[0].id, first.rows[0].id);
  }
});

test('البديل النصي للقسم فيه شرح وزر رجوع نصي', () => {
  const reg = buildRegistry();
  const text = buildCategoryText(reg, 'economy', {});
  assert.ok(text.includes('الاقتصاد'));
  assert.ok(text.includes('➪'));
  assert.ok(text.includes('✦'));
  assert.ok(text.includes('.الأوامر نص'));
});

test('قراءة وسيط القائمة: الرئيسية/قسم/نص كامل', () => {
  assert.deepEqual(parseMenuArg(''), { mode: 'home', category: null, page: 1 });
  assert.equal(parseMenuArg('ألعاب').mode, 'category');
  assert.equal(parseMenuArg('ألعاب').category, 'fun');
  assert.equal(parseMenuArg('ذكاء').category, 'ai');
  assert.equal(parseMenuArg('ai:2').page, 2);
  assert.equal(parseMenuArg('نص').mode, 'text');
  assert.equal(parseMenuArg('كامل').mode, 'text');
  assert.equal(parseMenuArg('عام').mode, 'text');
  assert.equal(parseMenuArg('شي غريب').mode, 'home');
});

test('رأس القائمة فيه DAZAI ASSISTANT وعدد الأوامر والتوقيت', () => {
  const reg = buildRegistry();
  const header = buildMenuHeader(reg, { isOwner: true, isGroup: true, isAdmin: true, responseMs: 120 });
  assert.ok(header.includes('DAZAI ASSISTANT'));
  assert.ok(header.includes('التوقيت'));
  assert.ok(header.includes('الأوامر'));
  assert.ok(header.length <= 1024);
});

test('كل قسم في القائمة له اسم عربي ووصف', () => {
  for (const key of MENU_CATEGORIES) {
    assert.ok(CATEGORY_LABELS[key], `قسم بلا اسم: ${key}`);
  }
  assert.equal(CATEGORY_LABELS.ai, 'الذكاء');
  assert.equal(CATEGORY_LABELS.admin, 'المجموعات');
  assert.equal(CATEGORY_LABELS.owner, 'التحكم');
});

test('أوامر 1.5.0 الجديدة مسجّلة وتعمل بالمرادفات', () => {
  const reg = buildRegistry();
  assert.equal(reg.findByName('المطور').id, 'developer');
  assert.equal(reg.findByName('رقمي').id, 'mynumber');
  assert.equal(reg.findByName('إعادة').id, 'again');
  assert.equal(reg.findByName('قول').id, 'quote');
  assert.equal(reg.findByName('جديد').id, 'whatsnew');
  assert.equal(reg.findByName('شخصيه').id, 'personality');
  assert.equal(reg.findByName('myjid').id, 'mynumber');
  assert.equal(reg.findByName('اقتباس').id, 'quote');
  for (const id of ['developer', 'mynumber', 'again', 'quote', 'whatsnew', 'personality']) {
    const cmd = reg.findById(id);
    assert.ok(cmd?.description, `وصف ناقص: ${id}`);
    assert.equal(typeof cmd.run, 'function');
  }
});

test('القائمة النصية الكاملة تحتفظ برأس DAZAI والأقسام واسم المطوّر', () => {
  const reg = buildRegistry();
  const chunks = buildFullMenu(reg, { isOwner: true, isGroup: true, isAdmin: true });
  const text = chunks.join('\n');
  assert.ok(text.includes('*DAZAI ASSISTANT*'));
  assert.ok(text.includes('محمد • haiderbyte'));
  assert.ok(text.includes('〖'));
  assert.ok(text.includes('➪'));
  for (const chunk of chunks) assert.ok(chunk.length <= 2800);
});

test('نص القائمة المختصر (تعليق الصورة) ضمن 1000 حرف وفيه الأقسام والإيموجي', () => {
  const reg = buildRegistry();
  const caption = buildMenuCaption(reg, { isOwner: true, isGroup: true, isAdmin: true, responseMs: 80 });
  assert.ok(caption.length <= 1000, `التعليق طويل: ${caption.length}`);
  assert.ok(caption.includes('DAZAI ASSISTANT'));
  assert.ok(caption.includes('الاقتصاد'));
  assert.ok(caption.includes('الذكاء'));
  assert.ok(caption.includes('.قائمة') || caption.includes('.ذكاء') || caption.includes('✦'));
  assert.ok(/[👑💰🧠🎮🛒🛠️🎨🛡️⚡]/u.test(caption));
  assert.ok(caption.trim().length > 0);

  // عضو عادي لا يظهر له قسم المالك ولا المجموعات
  const memberCaption = buildMenuCaption(reg, { isOwner: false, isGroup: false, isAdmin: false });
  assert.ok(!memberCaption.includes('التحكم'));
  assert.ok(!memberCaption.includes('المجموعات'));
  assert.ok(memberCaption.length <= 1000);
});

function makeMenuCtx({ rest = '', menuImage = 'assets/menu.jpg', failImage = false, isOwner = true } = {}) {
  const reg = buildRegistry();
  const calls = [];
  const ctx = {
    cfg: { prefixes: ['.'], botName: 'دزاي', timezone: 'Asia/Aden', menuImage, version: '1.6.0' },
    registry: reg,
    rest,
    isOwner,
    isGroup: isOwner,
    isAdmin: isOwner,
    now: () => Date.now(),
    receivedAt: Date.now() - 40,
    runtime: { startedAt: Date.now() - 5000 },
    jid: 'test@s.whatsapp.net',
    msg: { key: { id: 'm1' } },
    logger: { warn() {} },
    reply: async (text) => {
      calls.push({ type: 'text', text });
    },
    replyMenuList: async (spec, fallback) => {
      calls.push({ type: 'list', spec, fallback });
    },
    outbound: {
      sendImage: async (jid, buffer, caption, mimetype) => {
        if (failImage) throw new Error('image_failed');
        calls.push({ type: 'image', buffer, caption, mimetype });
      }
    }
  };
  return { ctx, calls, reg };
}

test('.قائمة يرسل الصورة مع النص المختصر كتعليق ثم القائمة التفاعلية بعدها ولا شيء في النهاية', async () => {
  const menuCmd = generalCommands.find((c) => c.id === 'menu');
  const { ctx, calls } = makeMenuCtx();
  await menuCmd.run(ctx);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].type, 'image');
  assert.equal(calls[0].mimetype, 'image/jpeg');
  assert.ok(Buffer.isBuffer(calls[0].buffer) && calls[0].buffer.length > 100);
  assert.equal(calls[0].buffer[0], 0xff);
  assert.equal(calls[0].buffer[1], 0xd8);
  assert.ok(calls[0].caption.includes('DAZAI ASSISTANT'));
  assert.ok(calls[0].caption.length <= 1000);
  assert.equal(calls[1].type, 'list');
  assert.equal(calls[1].spec.title, 'DAZAI ASSISTANT');
  for (const c of calls) assert.notEqual(c.type, 'text');
});

test('لو فشلت صورة القائمة نرسل النص المختصر ثم القائمة، بلا صورة لحالها', async () => {
  const menuCmd = generalCommands.find((c) => c.id === 'menu');
  const { ctx, calls } = makeMenuCtx({ failImage: true });
  await menuCmd.run(ctx);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].type, 'text');
  assert.ok(calls[0].text.includes('DAZAI ASSISTANT'));
  assert.equal(calls[1].type, 'list');
});

test('صورة القائمة يمكن تعطيلها من الإعداد (menuImage فارغ) فيروح النص المختصر ثم القائمة', async () => {
  const menuCmd = generalCommands.find((c) => c.id === 'menu');
  const { ctx, calls } = makeMenuCtx({ menuImage: '' });
  await menuCmd.run(ctx);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].type, 'text');
  assert.equal(calls[1].type, 'list');
});

test('قائمة القسم لا ترسل صورة الرأس؛ القائمة التفاعلية فقط', async () => {
  const menuCmd = generalCommands.find((c) => c.id === 'menu');
  const { ctx, calls } = makeMenuCtx({ rest: 'ألعاب' });
  await menuCmd.run(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'list');
});

test('.قائمة نص يرسل الصورة مع التعليق ثم النص الكامل', async () => {
  const menuCmd = generalCommands.find((c) => c.id === 'menu');
  const { ctx, calls } = makeMenuCtx({ rest: 'نص' });
  await menuCmd.run(ctx);
  assert.ok(calls.length >= 3);
  assert.equal(calls[0].type, 'image');
  assert.ok(calls[0].caption.includes('DAZAI ASSISTANT'));
  for (const c of calls.slice(1)) {
    assert.equal(c.type, 'text');
    assert.ok(c.text.length <= 2800);
  }
});
