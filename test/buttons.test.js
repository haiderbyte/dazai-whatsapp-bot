import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildButtonsContent,
  buildListContent,
  buttonsToText,
  listToText,
  isValidButtonId
} from '../src/lib/buttons.js';

test('بناء أزرار replyButtons مع حدود واتساب', () => {
  const many = Array.from({ length: 15 }, (_, i) => ({ id: `cmd:c${i}`, text: `أمر رقم ${i} طويل جدًا` }));
  const content = buildButtonsContent({ title: 'عنوان', body: 'اختر', footer: 'تذييل', buttons: many });
  assert.equal(content.replyButtons.buttons.length, 10);
  assert.ok(content.replyButtons.buttons[0].id.startsWith('cmd:'));
  assert.ok(content.replyButtons.buttons[0].text.length <= 24);
  assert.equal(content.replyButtons.header.title, 'عنوان');
  assert.equal(content.replyButtons.footer, 'تذييل');
});

test('رفض قائمة أزرار فارغة', () => {
  assert.throws(() => buildButtonsContent({ body: 'x', buttons: [] }));
});

test('تنظيف معرفات الأزرار غير الصالحة', () => {
  const content = buildButtonsContent({
    body: 'x',
    buttons: [{ id: 'bad id!! with spaces', text: 'زر' }]
  });
  assert.equal(isValidButtonId(content.replyButtons.buttons[0].id), true);
  assert.equal(isValidButtonId('bad id'), false);
});

test('بناء قائمة list بحد 10 صفوف', () => {
  const sections = [
    {
      title: 'القسم',
      rows: Array.from({ length: 12 }, (_, i) => ({
        id: `cmd:x${i}`,
        title: `خيار ${i} اسمه طويل جدًا جدًا`,
        description: 'وصف'
      }))
    }
  ];
  const content = buildListContent({ body: 'اختر', buttonText: 'افتح', sections });
  const rows = content.list.sections[0].rows;
  assert.equal(rows.length, 10);
  assert.ok(rows[0].title.length <= 24);
  assert.equal(content.list.buttonText, 'افتح');
});

test('البديل النصي للأزرار والقوائم', () => {
  const txt = buttonsToText({
    title: 'عنوان',
    body: 'اختر',
    buttons: [{ id: 'a', text: 'أول' }, { id: 'b', text: 'ثاني' }]
  });
  assert.match(txt, /1\) أول/);
  assert.match(txt, /2\) ثاني/);

  const listTxt = listToText({
    title: 'قائمة',
    sections: [{ title: 'قسم', rows: [{ title: 'صف', description: 'وصف' }] }]
  });
  assert.match(listTxt, /1\) صف — وصف/);
});
