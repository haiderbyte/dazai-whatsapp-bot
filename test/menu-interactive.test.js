/**
 * ملف: test/menu-interactive.test.js
 * اختبار إرسال القائمة التفاعلية برسالة واحدة والرجوع لصورة واحدة عند الفشل.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Outbound } from '../src/lib/outbound.js';

const IMG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

test('sendMenuInteractive يرسل interactiveMessage واحدًا فيه الصورة والأزرار', async () => {
  const sent = [];
  const sock = {
    sendMessage: async (jid, content, opts) => {
      sent.push({ jid, content, opts });
      return { key: { id: 'm1' } };
    }
  };
  const out = new Outbound({ sock, logger: null, limits: {} });
  await out.sendMenuInteractive('jid@s.whatsapp.net', {
    imageBuffer: IMG,
    imageMimetype: 'image/jpeg',
    body: 'DAZAI ASSISTANT',
    footer: 'دزاي',
    buttons: [{ id: 'menu:ai', text: 'الذكاء' }, { id: 'menu:fun', text: 'الألعاب' }],
    fallbackCaption: 'كابشن قصير'
  });
  assert.equal(sent.length, 1);
  const content = sent[0].content;
  assert.ok(content.interactive);
  assert.equal(content.interactive.header.image, IMG);
  assert.equal(content.interactive.nativeFlow.buttons.length, 2);
  assert.equal(content.interactive.nativeFlow.buttons[0].type, 'quick_reply');
});

test('لو فشل التفاعلي نرسل صورة واحدة بكابشن مختصر بلا رسالة ثانية', async () => {
  const sent = [];
  const sock = {
    sendMessage: async (jid, content, opts) => {
      sent.push({ jid, content, opts });
      if (content.interactive) throw new Error('interactive unsupported');
      return { key: { id: 'm2' } };
    }
  };
  const warns = [];
  const out = new Outbound({ sock, logger: { warn: (...a) => warns.push(a) }, limits: {} });
  await out.sendMenuInteractive('jid@s.whatsapp.net', {
    imageBuffer: IMG,
    imageMimetype: 'image/jpeg',
    body: 'نص طويل',
    buttons: [{ id: 'menu:ai', text: 'الذكاء' }],
    fallbackCaption: 'كابشن قصير'
  });
  const interactiveTries = sent.filter((x) => x.content.interactive);
  const fallback = sent.filter((x) => !x.content.interactive);
  assert.equal(interactiveTries.length, 2);
  assert.equal(fallback.length, 1);
  assert.deepEqual(fallback[0].content.image, IMG);
  assert.equal(fallback[0].content.caption, 'كابشن قصير');
  assert.equal(fallback[0].content.text, undefined);
  assert.equal(fallback[0].content.list, undefined);
});
