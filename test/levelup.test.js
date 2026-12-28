/**
 * اختبارات 1.10.29: أمر «.ليفل» وبطاقة المستوى عبر Dazai API
 * (`/api/levelup?avatar=&name=&level=&xp=`) — الصورة والتعليق والرجوع النصي عند الفشل.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { levelupCommands, levelupStats, levelupParams, runLevelup } from '../src/plugins/levelup.js';
import { DEFAULT_WELCOME_AVATAR } from '../src/lib/stellar-media.js';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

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
      return { error: { code: 'http_500', message: 'تعذّر توليد البطاقة' } };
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

function makeCtx({ xp = 1200, avatar = 'https://pps.whatsapp.net/avatar.jpg', sendImageFails = false } = {}) {
  const calls = { sent: [], replies: [] };
  const ctx = {
    cfg: { botName: 'دزاري', economy: { xpPerLevel: 500 }, dazaiApiUrl: 'https://dazai-api.vercel.app' },
    jid: '123@g.us',
    groupId: '123@g.us',
    sender: '967771111111@s.whatsapp.net',
    mentions: [],
    quotedSender: null,
    memberKey: (j) => j,
    members: { nameOf: () => 'محمد' },
    economy: {
      getUser: () => ({ xp, name: 'محمد' }),
    },
    sock: { profilePictureUrl: async () => avatar },
    env: {},
    fetchImpl: undefined,
    sendImage: async (buffer, caption, mimetype) => {
      if (sendImageFails) throw new Error('image send failed');
      calls.sent.push({ buffer, caption, mimetype });
    },
    reply: async (text) => {
      calls.replies.push(text);
    },
  };
  return { ctx, calls };
}

test('1.10.29: الأمر .ليفل مسجّل في قائمة أوامر المستوى باسم قصير وبإيموجي', () => {
  const cmd = levelupCommands.find((c) => c.id === 'levelup');
  assert.ok(cmd);
  assert.equal(cmd.name, 'ليفل');
  assert.equal(cmd.category, 'economy');
  assert.ok(cmd.aliases.includes('لفل'));
  assert.ok(cmd.description.length > 0);
});

test('1.10.29: levelupStats يحسب المستوى والخبرة داخل المستوى والنسبة', () => {
  const s = levelupStats(1200, 500);
  assert.equal(s.level, 3);
  assert.equal(s.xp, 200);
  assert.equal(s.per, 500);
  assert.equal(s.pct, 40);
  const first = levelupStats(0, 500);
  assert.equal(first.level, 1);
  assert.equal(first.xp, 0);
});

test('1.10.29: levelupParams ينظّف الاسم ويضبط الحدود', () => {
  const p = levelupParams({ avatar: 'https://x/y.png', name: '  محمد   أحمد ', level: 4, xp: 80 });
  assert.equal(p.name, 'محمد أحمد');
  assert.equal(p.level, 4);
  assert.equal(p.xp, 80);
  assert.equal(levelupParams({ avatar: 'a', name: '', level: 0, xp: -5 }).level, 1);
  assert.equal(levelupParams({ avatar: 'a', name: '', level: 0, xp: -5 }).xp, 0);
});

test('1.10.29: .ليفل يجلب البطاقة من Dazai API ويرسلها بصورة وتعليق', async () => {
  const { ctx, calls } = makeCtx({ xp: 1200 });
  await withFetch(pngResponse, async (urls) => {
    await runLevelup(ctx);
    assert.equal(urls.length, 1);
    const u = new URL(urls[0]);
    assert.equal(u.pathname, '/api/levelup');
    assert.equal(u.searchParams.get('avatar'), 'https://pps.whatsapp.net/avatar.jpg');
    assert.equal(u.searchParams.get('name'), 'محمد');
    assert.equal(u.searchParams.get('level'), '3');
    assert.equal(u.searchParams.get('xp'), '200');
  });
  assert.equal(calls.sent.length, 1);
  assert.deepEqual(calls.sent[0].buffer, PNG);
  assert.equal(calls.sent[0].mimetype, 'image/png');
  assert.match(calls.sent[0].caption, /محمد/);
  assert.match(calls.sent[0].caption, /3/);
  assert.match(calls.sent[0].caption, /40%/);
  assert.equal(calls.replies.length, 0);
});

test('1.10.29: .ليفل يستخدم الصورة الافتراضية إن غابت صورة العضو', async () => {
  const { ctx } = makeCtx({ avatar: '' });
  await withFetch(pngResponse, async (urls) => {
    await runLevelup(ctx);
    const u = new URL(urls[0]);
    assert.equal(u.searchParams.get('avatar'), DEFAULT_WELCOME_AVATAR);
  });
});

test('1.10.29: .ليفل يرد برسالة خطأ عربية إن فشل الـAPI', async () => {
  const { ctx, calls } = makeCtx();
  await withFetch(errorResponse, async () => {
    await runLevelup(ctx);
  });
  assert.equal(calls.sent.length, 0);
  assert.equal(calls.replies.length, 1);
  assert.match(calls.replies[0], /تعذّر توليد البطاقة/);
});

test('1.10.29: .ليفل يرسل التعليق نصًا إن فشل إرسال الصورة', async () => {
  const { ctx, calls } = makeCtx({ sendImageFails: true });
  await withFetch(pngResponse, async () => {
    await runLevelup(ctx);
  });
  assert.equal(calls.replies.length, 1);
  assert.match(calls.replies[0], /المستوى/);
});
