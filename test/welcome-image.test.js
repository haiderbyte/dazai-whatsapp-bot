/**
 * ملف: test/welcome-image.test.js
 * اختبارات 1.10.12: صورة ترحيب welcome2 للأعضاء الجدد عبر Dazai API
 * (`/api/welcome?name=&group=&count=&avatar=&background=`) مع منشن العضو،
 * والرجوع لنص الترحيب العادي لو فشلت الصورة.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageHandler } from '../src/handler.js';
import {
  buildWelcomeImage,
  DEFAULT_WELCOME_AVATAR,
  DEFAULT_WELCOME_BACKGROUND,
} from '../src/lib/stellar-media.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GROUP = '120363000000000000@g.us';

function pngResponse() {
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'image/png' },
    async arrayBuffer() {
      return PNG.buffer.slice(PNG.byteOffset, PNG.byteOffset + PNG.byteLength);
    },
    async json() {
      return {};
    },
  };
}

function errorResponse() {
  return {
    ok: false,
    status: 500,
    headers: { get: () => 'application/json' },
    async arrayBuffer() {
      return new ArrayBuffer(0);
    },
    async json() {
      return { error: { code: 'http_500', message: 'تعذّر توليد الصورة' } };
    },
  };
}

async function withFetch(responder, run) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push(String(url));
    return responder(String(url), opts);
  };
  try {
    return await run(calls);
  } finally {
    globalThis.fetch = original;
  }
}

function makeHandler({
  groupSettings = { welcome: true, welcomeText: 'أهلًا {name} 👋' },
  meta = { subject: 'مجموعة الاختبار', participants: [{ id: '1@s.whatsapp.net' }, { id: '2@s.whatsapp.net' }, { id: '3@s.whatsapp.net' }] },
  avatarUrl = 'https://pps.whatsapp.net/avatar.jpg',
  sendImageFails = false,
} = {}) {
  const sent = { images: [], texts: [] };
  const sock = {
    groupMetadata: async () => meta,
    profilePictureUrl: async () => avatarUrl,
  };
  const services = {
    groups: { get: () => groupSettings },
    outbound: {
      sendImage: async (jid, buffer, caption, mimetype, opts) => {
        if (sendImageFails) throw new Error('image send failed');
        sent.images.push({ jid, buffer, caption, mimetype, opts });
      },
      sendText: async (jid, text, opts) => {
        sent.texts.push({ jid, text, opts });
      },
    },
    runtime: {},
  };
  const handler = new MessageHandler({
    sock,
    cfg: {},
    logger: { warn() {}, debug() {}, error() {} },
    services,
  });
  return { handler, sent };
}

test('buildWelcomeImage يبني رابط /api/welcome بالوسائط الصحيحة', async () => {
  await withFetch(pngResponse, async (calls) => {
    const res = await buildWelcomeImage({ cfg: {} }, { name: 'محمد', group: 'مجموعة الاختبار', count: 7, avatar: 'https://pps.whatsapp.net/a.jpg' });
    assert.equal(res.ok, true);
    assert.equal(res.contentType, 'image/png');
    assert.equal(calls.length, 1);
    const u = new URL(calls[0]);
    assert.equal(u.pathname, '/api/welcome');
    assert.equal(u.searchParams.get('name'), 'محمد');
    assert.equal(u.searchParams.get('group'), 'مجموعة الاختبار');
    assert.equal(u.searchParams.get('count'), '7');
    assert.equal(u.searchParams.get('avatar'), 'https://pps.whatsapp.net/a.jpg');
    assert.equal(u.searchParams.get('background'), DEFAULT_WELCOME_BACKGROUND);
  });
});

test('buildWelcomeImage يستخدم الصورة الافتراضية للعضو والخلفية لو ما توفرت', async () => {
  await withFetch(pngResponse, async (calls) => {
    const res = await buildWelcomeImage({ cfg: { welcomeBackground: 'https://example.com/bg.png' } }, { name: 'سالم', group: '', count: 3 });
    assert.equal(res.ok, true);
    const u = new URL(calls[0]);
    assert.equal(u.searchParams.get('avatar'), DEFAULT_WELCOME_AVATAR);
    assert.equal(u.searchParams.get('background'), 'https://example.com/bg.png');
    assert.equal(u.searchParams.get('group'), 'المجموعة');
  });
  await withFetch(pngResponse, async (calls) => {
    const res = await buildWelcomeImage({ cfg: {} }, { name: '   ' });
    assert.equal(res.ok, false);
    assert.equal(res.error.code, 'invalid_input');
    assert.equal(calls.length, 0);
  });
});

test('ترحيب عضو جديد يرسل صورة welcome2 مع منشن العضو واسم المجموعة وعدد الأعضاء', async () => {
  const { handler, sent } = makeHandler();
  await withFetch(pngResponse, async (calls) => {
    await handler.onParticipants({ id: GROUP, action: 'add', participants: [{ id: '967778668253@s.whatsapp.net', notify: 'محمد' }] });
    assert.equal(calls.length, 1);
    const u = new URL(calls[0]);
    assert.equal(u.pathname, '/api/welcome');
    assert.equal(u.searchParams.get('name'), 'محمد');
    assert.equal(u.searchParams.get('group'), 'مجموعة الاختبار');
    assert.equal(u.searchParams.get('count'), '3');
    assert.equal(u.searchParams.get('avatar'), 'https://pps.whatsapp.net/avatar.jpg');
    assert.equal(u.searchParams.get('background'), DEFAULT_WELCOME_BACKGROUND);

    assert.equal(sent.images.length, 1);
    assert.equal(sent.texts.length, 0);
    const img = sent.images[0];
    assert.equal(img.jid, GROUP);
    assert.deepEqual(img.buffer, PNG);
    assert.equal(img.mimetype, 'image/png');
    assert.equal(img.caption, 'أهلًا @967778668253 👋');
    assert.deepEqual(img.opts.mentions, ['967778668253@s.whatsapp.net']);
  });
});

test('اسم العضو يُؤخذ من آخر pushName محفوظ ثم الرقم', async () => {
  const { handler } = makeHandler();
  assert.equal(handler._memberName('967711111111@s.whatsapp.net', { id: '967711111111@s.whatsapp.net' }), '967711111111');
  handler.pushNames.set('967711111111@s.whatsapp.net', 'أبو أحمد');
  assert.equal(handler._memberName('967711111111@s.whatsapp.net', '967711111111@s.whatsapp.net'), 'أبو أحمد');
});

test('لو فشل توليد الصورة يرجع لنص الترحيب مع المنشن', async () => {
  const { handler, sent } = makeHandler();
  await withFetch(errorResponse, async () => {
    await handler.onParticipants({ id: GROUP, action: 'add', participants: ['967711111111@s.whatsapp.net'] });
  });
  assert.equal(sent.images.length, 0);
  assert.equal(sent.texts.length, 1);
  assert.equal(sent.texts[0].text, 'أهلًا @967711111111 👋');
  assert.deepEqual(sent.texts[0].opts.mentions, ['967711111111@s.whatsapp.net']);
});

test('لو فشل إرسال الصورة يرجع لنص الترحيب', async () => {
  const { handler, sent } = makeHandler({ sendImageFails: true });
  await withFetch(pngResponse, async () => {
    await handler.onParticipants({ id: GROUP, action: 'add', participants: ['967711111111@s.whatsapp.net'] });
  });
  assert.equal(sent.images.length, 0);
  assert.equal(sent.texts.length, 1);
  assert.equal(sent.texts[0].text, 'أهلًا @967711111111 👋');
});

test('بدون ترحيب مفعّل ما يرسل شي، والوداع يبقى نصًا فقط', async () => {
  const off = makeHandler({ groupSettings: { welcome: false, welcomeText: 'أهلًا {name}' } });
  await withFetch(pngResponse, async (calls) => {
    await off.handler.onParticipants({ id: GROUP, action: 'add', participants: ['967711111111@s.whatsapp.net'] });
    assert.equal(calls.length, 0);
  });
  assert.equal(off.sent.images.length, 0);
  assert.equal(off.sent.texts.length, 0);

  const bye = makeHandler({
    groupSettings: { welcome: true, goodbye: true, goodbyeText: 'مع السلامة {name}' },
  });
  await withFetch(pngResponse, async (calls) => {
    await bye.handler.onParticipants({ id: GROUP, action: 'remove', participants: ['967711111111@s.whatsapp.net'] });
    assert.equal(calls.length, 0);
  });
  assert.equal(bye.sent.images.length, 0);
  assert.equal(bye.sent.texts.length, 1);
  assert.equal(bye.sent.texts[0].text, 'مع السلامة @967711111111');
});

test('لو تعذّر جلب صورة العضو يكمل بالصورة الافتراضية', async () => {
  const { handler, sent } = makeHandler({ avatarUrl: '' });
  await withFetch(pngResponse, async (calls) => {
    await handler.onParticipants({ id: GROUP, action: 'add', participants: ['967711111111@s.whatsapp.net'] });
    const u = new URL(calls[0]);
    assert.equal(u.searchParams.get('avatar'), DEFAULT_WELCOME_AVATAR);
  });
  assert.equal(sent.images.length, 1);
});
