/**
 * ملف: test/frames.test.js
 * اختبارات لغة الزخرفة الموحّدة: الإطارات ╭─╮┃╰─╯، الرموز ✦ ❖ 〖〗 ┇ ≡،
 *         الفواصل، تقسيم الرسائل الطويلة، ورأس DAZAI ASSISTANT.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  frame,
  okFrame,
  errFrame,
  infoFrame,
  bullets,
  kv,
  BRAND,
  DEVELOPER,
  DIVIDER,
  SEPARATOR,
  ORN,
  sectionBar,
  sectionEnd,
  section,
  header,
  banner,
  chunkText
} from '../src/lib/frames.js';

test('الإطار يحتوي العنوان والأسطر ولا يُلحق اسم المطوّر افتراضيًا', () => {
  const out = frame('عنوان تجريبي', ['سطر أول', 'سطر ثاني']);
  const lines = out.split('\n');
  assert.ok(out.includes('عنوان تجريبي'));
  assert.equal(lines.length, 4);
  assert.equal(lines[1], '┃ سطر أول');
  assert.ok(lines[0].startsWith('╭'));
  assert.ok(lines[0].includes('❖'));
  assert.ok(lines[0].includes('〖'));
  assert.ok(lines[3].startsWith('╰'));
  // قاعدة المالك: لا اسم مطوّر في تذييل الردود العادية
  assert.ok(!out.includes(BRAND));
  assert.ok(!out.includes('haiderbyte'));
});

test('الإطار يقبل تذييلًا صريحًا ويتعامل مع النص الفارغ والمتعدد الأسطر', () => {
  const withFooter = frame('عنوان', ['x'], { footer: 'محمد • haiderbyte' });
  assert.ok(withFooter.includes('محمد • haiderbyte'));
  assert.ok(withFooter.split('\n')[2].startsWith('╰'));

  const empty = frame('', []);
  assert.equal(empty.split('\n').length, 2);
  assert.ok(empty.includes('╭'));
  assert.ok(empty.includes('╰'));

  const multi = frame('عنوان', ['أ\nب']);
  assert.ok(multi.includes('┃ أ'));
  assert.ok(multi.includes('┃ ب'));

  const raw = frame('عنوان', ['سطر جاهز'], { raw: true });
  assert.ok(raw.includes('\nسطر جاهز\n'));
});

test('أطر النجاح والخطأ والمعلومة والعناصر المساعدة', () => {
  assert.ok(okFrame('تم الحفظ').includes('✅'));
  assert.ok(errFrame('صار خطأ').includes('⚠️'));
  assert.ok(infoFrame('ملاحظة').includes('🔔'));
  assert.deepEqual(bullets(['a', '', 'b']), ['✦ a', '✦ b']);
  assert.equal(kv('المستوى', '3'), '✦ المستوى: 3');
  assert.ok(DIVIDER.includes('─'));
  assert.ok(DIVIDER.includes('❖'));
  assert.ok(SEPARATOR.includes('≡'));
  assert.ok(sectionBar('قسم').includes('قسم'));
  assert.ok(sectionBar('قسم').startsWith('╭'));
  assert.equal(sectionEnd(), '╰─ ❖');
  assert.ok(header('قائمة', 'وصف').includes('قائمة'));
  assert.ok(header('قائمة').includes('❖'));
  assert.equal(DEVELOPER.name, 'محمد');
  assert.equal(DEVELOPER.handle, 'haiderbyte');
});

test('القسم داخل رسالة يُبنى بأسطر ┃ ومغلق بسطر ╰', () => {
  const out = section('الألعاب', ['✦ .كويز', '➪ لعبة أسئلة'], { emoji: '🎮', footer: '3 أوامر' });
  const lines = out.split('\n');
  assert.ok(lines[0].includes('🎮'));
  assert.ok(lines[0].includes('الألعاب'));
  assert.ok(lines[0].includes('〖'));
  assert.ok(lines[1].startsWith('┃ '));
  assert.ok(lines[lines.length - 1].startsWith('╰'));
  assert.ok(out.includes('3 أوامر'));
});

test('رأس DAZAI ASSISTANT كما في القائمة', () => {
  const lines = banner('دزاي', ['🕒 22:00', '📋 92 أمرًا']);
  assert.ok(lines[0].includes('DAZAI ASSISTANT'));
  assert.ok(lines[0].startsWith('╭━━┃'));
  assert.ok(lines.some((l) => l.includes('أهلاً بك في دزاي')));
  assert.ok(lines.some((l) => l.includes('92 أمرًا')));
  assert.ok(lines[lines.length - 1].startsWith('╰'));
});

test('تقسيم الرسائل الطويلة يحفظ الحد ويضيف فاصلًا مزخرفًا', () => {
  const long = Array.from({ length: 40 }, (_, i) => `سطر رقم ${i} فيه كلام طويل شوي`).join('\n');
  const parts = chunkText(long, 200);
  assert.ok(parts.length > 1);
  for (const p of parts) assert.ok(p.length <= 260, `جزء أطول من الحد: ${p.length}`);
  assert.ok(parts[1].includes(SEPARATOR));
  assert.deepEqual(chunkText('قصير', 200), ['قصير']);
  assert.deepEqual(chunkText('', 200), []);
  // سطر واحد أطول من الحد يُقطع
  const oneLine = 'كلمة '.repeat(120);
  const cut = chunkText(oneLine, 200);
  assert.ok(cut.length > 1);
  for (const p of cut) assert.ok(p.length <= 260);
});

test('الرموز كلها معرّفة في ORN ومتّسقة', () => {
  assert.equal(ORN.star, '✦');
  assert.equal(ORN.diamond, '❖');
  assert.equal(ORN.pipe, '┇');
  assert.equal(ORN.triple, '≡');
  assert.equal(ORN.open, '〖');
  assert.equal(ORN.close, '〗');
  assert.equal(ORN.bar, '┃');
});
