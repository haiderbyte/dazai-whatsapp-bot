/**
 * ملف: test/cat-image-1123.test.js
 * اختبار 1.12.3: أمر «.قطه» يجرّب أولًا مصدر nezuko /api/fun/cat-image (يرجّع الصورة نفسها
 * لا JSON) ويرجع إلى Dazai API /api/cat عند فشل الإرسال.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { dazaiApiCommands } from '../src/plugins/dazai-api.js';

const NEZUKO_CAT_API = 'https://api.nezuko-wa.web.id/api/fun/cat-image';

test('.قطه: يرسل صورة cat-image مباشرة عند النجاح', async () => {
  const cat = dazaiApiCommands.find((c) => c.id === 'cat');
  const sent = [];
  let replied = null;
  const ctx = {
    jid: 'g@g.us',
    msg: { key: { id: 'm1' } },
    outbound: { send: async (jid, content) => { sent.push(content); return { key: { id: 'm2' } }; } },
    reply: async (t) => { replied = t; return null; }
  };
  await cat.run(ctx);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].image, { url: NEZUKO_CAT_API });
  assert.ok(String(sent[0].caption).includes('قطة'));
  assert.equal(replied, null);
});

test('.قطه: يرجع إلى Dazai API /api/cat لو فشل إرسال cat-image', async () => {
  const cat = dazaiApiCommands.find((c) => c.id === 'cat');
  const calls = [];
  const ctx = {
    jid: 'g@g.us',
    cfg: {},
    env: {},
    sendImageUrl: async () => true,
    outbound: { send: async () => { throw new Error('boom'); } },
    reply: async (t) => { calls.push(String(t)); return null; }
  };
  // dazaiGetFor يعتمد على fetch العام؛ نجعل fetch يفشل فتُرد رسالة خطأ عربية من الأمر
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline'); };
  try {
    await cat.run(ctx);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.ok(calls.length >= 1, 'المتوقع رد نصّي من مسار Dazai API');
});
