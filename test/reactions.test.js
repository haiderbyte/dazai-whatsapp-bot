/**
 * ملف: test/reactions.test.js
 * اختبارات التفاعل (1.10.26): إيموجي الأمر، تفاعل رسائل المالك، وأوامر «.تفاعل».
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry, withCommandReactions, DEFAULT_REACTIONS } from '../src/commands/index.js';
import {
  reactionsEnabled,
  setReactionsEnabled,
  ownerReactionsEnabled,
  setOwnerReactions
} from '../src/data/reactions.js';
import {
  reactToOwnerMessages,
  pickOwnerEmoji,
  OWNER_REACTION_EMOJIS,
  resetOwnerReactionState,
  ownerMessageKind
} from '../src/lib/owner-reactions.js';
import { reactionToggleCommand } from '../src/plugins/reaction-toggle.js';

function liveCtx(overrides = {}) {
  const reacts = [];
  const replies = [];
  const ctx = {
    cfg: { prefixes: ['.'] },
    jid: 'g@g.us',
    sender: '9677@s.whatsapp.net',
    key: { id: 'k1', remoteJid: 'g@g.us' },
    msg: { key: { id: 'k1', remoteJid: 'g@g.us' } },
    isOwner: false,
    args: [],
    rest: '',
    sock: {
      user: { id: '9677:1@s.whatsapp.net' },
      sendPresenceUpdate: async () => {},
      sendMessage: async (_jid, content) => {
        if (content?.react) reacts.push(content.react.text);
        return null;
      }
    },
    reply: async (t) => replies.push(String(t)),
    panel: async (title, lines) => replies.push(`${title}\n${(lines || []).join('\n')}`),
    ...overrides
  };
  return { ctx, reacts, replies };
}

test('1.10.26: التفاعل يبدأ بـ⏳ ثم إيموجي الأمر عند النجاح', async () => {
  const cmd = withCommandReactions({ id: 'download', name: 'تحميل', category: 'tools', async run() { return null; } });
  const { ctx, reacts } = liveCtx();
  await cmd.run(ctx);
  assert.deepEqual(reacts, [DEFAULT_REACTIONS.running, '📥']);
});

test('1.10.26: التفاعل يرسل ❌ عند فشل الأمر', async () => {
  const cmd = withCommandReactions({ id: 'x1', name: 'امر_تجربه', category: 'tools', async run() { throw new Error('boom'); } });
  const { ctx, reacts } = liveCtx();
  await assert.rejects(() => cmd.run(ctx));
  assert.equal(reacts.at(-1), '❌');
});

test('1.10.26: تفاعل الأوامر يطبَّق على المالك والأعضاء، ويتوقف عند إيقافه', async () => {
  const cmd = withCommandReactions({ id: 'menu', name: 'قائمة', category: 'general', async run() { return null; } });
  const owner = liveCtx({ isOwner: true });
  await cmd.run(owner.ctx);
  assert.ok(owner.reacts.length > 0);

  setReactionsEnabled(false);
  assert.equal(reactionsEnabled(), false);
  const normal = liveCtx();
  await cmd.run(normal.ctx);
  assert.equal(normal.reacts.length, 0);
  setReactionsEnabled(true);
  assert.equal(reactionsEnabled(), true);
});

test('1.10.26: أمر «.تفاعل» يشغّل/يوقف تفاعل رسائل المالك وتفاعل الأوامر', async () => {
  assert.equal(reactionToggleCommand.ownerOnly, true);
  const off = liveCtx({ args: ['ايقاف'], rest: 'ايقاف' });
  await reactionToggleCommand.run(off.ctx);
  assert.equal(ownerReactionsEnabled(), false);
  const on = liveCtx({ args: ['تشغيل'], rest: 'تشغيل' });
  await reactionToggleCommand.run(on.ctx);
  assert.equal(ownerReactionsEnabled(), true);

  const cmdOff = liveCtx({ args: ['الاوامر', 'ايقاف'], rest: 'الاوامر ايقاف' });
  await reactionToggleCommand.run(cmdOff.ctx);
  assert.equal(reactionsEnabled(), false);
  const cmdOn = liveCtx({ args: ['الاوامر', 'تشغيل'], rest: 'الاوامر تشغيل' });
  await reactionToggleCommand.run(cmdOn.ctx);
  assert.equal(reactionsEnabled(), true);

  const status = liveCtx();
  await reactionToggleCommand.run(status.ctx);
  assert.ok(status.replies.join('\n').includes('مفعّل'));
});

const OWNER = '967778668253';

function ownerSock() {
  const sent = [];
  const sock = {
    user: { id: '212630621586:1@s.whatsapp.net' },
    sendMessage: async (jid, content) => {
      if (content?.react) sent.push({ jid, text: content.react.text, key: content.react.key });
      return null;
    }
  };
  return { sock, sent };
}

test('1.11.1: قائمة الإيموجي كبيرة (50+) وبلا تكرار متتالٍ', () => {
  assert.ok(OWNER_REACTION_EMOJIS.length >= 50);
  assert.equal(new Set(OWNER_REACTION_EMOJIS).size, OWNER_REACTION_EMOJIS.length);
  assert.equal(pickOwnerEmoji(() => 0), OWNER_REACTION_EMOJIS[0]);
  // مع تجنّب آخر إيموجي لا يرجع نفسه أبدًا
  for (let i = 0; i < OWNER_REACTION_EMOJIS.length; i += 1) {
    const avoid = OWNER_REACTION_EMOJIS[i];
    for (const r of [0, 0.25, 0.5, 0.75, 0.999]) {
      assert.notEqual(pickOwnerEmoji(() => r, avoid), avoid);
    }
  }
  resetOwnerReactionState();
  let prev = '';
  for (let i = 0; i < 120; i += 1) {
    const e = pickOwnerEmoji(() => 0, prev);
    assert.notEqual(e, prev);
    prev = e;
  }
});

test('1.11.1: البوت يتفاعل على كل رسالة يرسلها المالك — نص، صورة، فيديو، ملصق، صوت، ملف', async () => {
  resetOwnerReactionState();
  setOwnerReactions(true);
  const { sock, sent } = ownerSock();
  const from = `${OWNER}@s.whatsapp.net`;
  const messages = [
    { key: { id: 't1', remoteJid: from }, message: { conversation: 'هلا' } },
    { key: { id: 't2', remoteJid: from }, message: { imageMessage: { caption: 'صورة' } } },
    { key: { id: 't3', remoteJid: from }, message: { videoMessage: { caption: 'فيديو' } } },
    { key: { id: 't4', remoteJid: from }, message: { stickerMessage: {} } },
    { key: { id: 't5', remoteJid: from }, message: { audioMessage: {} } },
    { key: { id: 't6', remoteJid: from }, message: { documentMessage: { fileName: 'a.pdf' } } },
    { key: { id: 't7', remoteJid: from }, message: { documentWithCaptionMessage: { message: { documentMessage: {} } } } },
    { key: { id: 't8', remoteJid: from }, message: { viewOnceMessageV2: { message: { imageMessage: {} } } } }
  ];
  const out = await reactToOwnerMessages(sock, { type: 'notify', messages }, { owners: [OWNER], delayMs: 0, rng: () => 0.5 });
  assert.equal(out.length, messages.length);
  assert.equal(sent.length, messages.length);
  for (const r of sent) assert.ok(OWNER_REACTION_EMOJIS.includes(r.text));
  // بلا تكرار متتالٍ
  for (let i = 1; i < out.length; i += 1) assert.notEqual(out[i], out[i - 1]);
  assert.equal(ownerMessageKind({ documentMessage: {} }), 'document');
  assert.equal(ownerMessageKind({ stickerMessage: {} }), 'sticker');
  assert.equal(ownerMessageKind({ audioMessage: {} }), 'audio');
  assert.equal(ownerMessageKind({ imageMessage: {} }), 'image');
  assert.equal(ownerMessageKind({ videoMessage: {} }), 'video');
  assert.equal(ownerMessageKind({ conversation: 'نص' }), 'text');
});

test('1.11.1: يتفاعل مع المالك من مجموعة (@lid/رقم) ومعرفات بديلة، ويتجاهل غير المالك والبوت', async () => {
  resetOwnerReactionState();
  setOwnerReactions(true);
  const { sock, sent } = ownerSock();
  const messages = [
    // عضو عادي في مجموعة
    { key: { id: 'g1', remoteJid: 'g@g.us', fromMe: false, participant: '111222333@s.whatsapp.net' }, message: { conversation: 'عضو' } },
    // المالك في مجموعة عبر رقمه
    { key: { id: 'g2', remoteJid: 'g@g.us', fromMe: false, participant: `${OWNER}@s.whatsapp.net` }, message: { imageMessage: {} } },
    // المالك في مجموعة عبر @lid مع senderPn
    { key: { id: 'g3', remoteJid: 'g@g.us', fromMe: false, participant: '159266497376496@lid', senderPn: `${OWNER}@s.whatsapp.net` }, message: { stickerMessage: {} } },
    // المالك في الخاص
    { key: { id: 'p1', remoteJid: `${OWNER}@s.whatsapp.net`, fromMe: false }, message: { audioMessage: {} } },
    // رسالة البوت نفسه (من الرقم الآخر) — تتجاهل
    { key: { id: 'b1', remoteJid: `${OWNER}@s.whatsapp.net`, fromMe: true }, message: { conversation: 'رد البوت' } },
    // المالك يرسل أمرًا — له تفاعل الأوامر ولا يتكرر هنا
    { key: { id: 'c1', remoteJid: `${OWNER}@s.whatsapp.net`, fromMe: false }, message: { conversation: '.قائمة' } },
    // تفاعل/بروتوكول — تتجاهل
    { key: { id: 'r1', remoteJid: `${OWNER}@s.whatsapp.net`, fromMe: false }, message: { reactionMessage: { text: '🔥' }, reaction: { text: '🔥' } } },
    { key: { id: 'pr1', remoteJid: `${OWNER}@s.whatsapp.net`, fromMe: false }, message: { protocolMessage: {} } },
    // حالة — تتجاهل
    { key: { id: 's1', remoteJid: 'status@broadcast', fromMe: false }, message: { conversation: 'حالة' } }
  ];
  const out = await reactToOwnerMessages(sock, { type: 'notify', messages }, {
    owners: [OWNER],
    prefixes: ['.'],
    delayMs: 0,
    rng: () => 0.5
  });
  assert.equal(out.length, 3);
  assert.deepEqual(sent.map((s) => s.key.id), ['g2', 'g3', 'p1']);
  assert.ok(sent.some((s) => s.key.id === 'p1'));
  // نفس الرسالة لو وصلت مرة ثانية لا يتكرر التفاعل
  const again = await reactToOwnerMessages(sock, { type: 'append', messages }, { owners: [OWNER], prefixes: ['.'], delayMs: 0 });
  assert.equal(again.length, 0);
});

test('1.11.1: يتوقف تفاعل رسائل المالك عند إيقافه ولا يتفاعل بلا قائمة مالكين', async () => {
  resetOwnerReactionState();
  const { sock, sent } = ownerSock();
  const from = `${OWNER}@s.whatsapp.net`;
  const upsert = {
    type: 'notify',
    messages: [{ key: { id: 'off1', remoteJid: from }, message: { conversation: 'هلا' } }]
  };
  setOwnerReactions(false);
  const out = await reactToOwnerMessages(sock, upsert, { owners: [OWNER], delayMs: 0 });
  assert.equal(out.length, 0);
  setOwnerReactions(true);
  const noOwners = await reactToOwnerMessages(sock, upsert, { owners: [], delayMs: 0 });
  assert.equal(noOwners.length, 0);
  assert.equal(sent.length, 0);
});

test('1.11.1: يدعم تشغيل البوت على رقم المالك نفسه (fromMe) إن كان رقم البوت في قائمة المالكين', async () => {
  resetOwnerReactionState();
  setOwnerReactions(true);
  const { sock, sent } = ownerSock();
  sock.user = { id: `${OWNER}:2@s.whatsapp.net` };
  const upsert = {
    type: 'notify',
    messages: [
      { key: { id: 'o1', remoteJid: 'g@g.us', fromMe: true, participant: `${OWNER}@s.whatsapp.net` }, message: { imageMessage: {} } },
      { key: { id: 'o2', remoteJid: 'g@g.us', fromMe: true, participant: `${OWNER}@s.whatsapp.net` }, message: { conversation: 'رد البوت' } }
    ]
  };
  const out = await reactToOwnerMessages(sock, upsert, {
    owners: [OWNER],
    isOwn: (id) => id === 'o2',
    delayMs: 0,
    rng: () => 0.3
  });
  assert.equal(out.length, 1);
  assert.equal(sent[0].key.id, 'o1');
});

test('1.10.26: التفاعل يغطي أوامر القوائم أيضًا', () => {
  const reg = buildRegistry();
  for (const id of ['menu', 'groupMenu', 'help']) {
    const cmd = reg.findById(id);
    assert.ok(cmd, `أمر مفقود: ${id}`);
    assert.equal(typeof cmd.run, 'function');
  }
  const menu = reg.findById('menu');
  const flame = liveCtx({ now: () => Date.now(), registry: reg, outbound: { send: async () => null, typing: async () => {} } });
  return menu.run(flame.ctx).then(
    () => assert.ok(flame.reacts.includes(DEFAULT_REACTIONS.running)),
    () => assert.ok(flame.reacts.includes(DEFAULT_REACTIONS.running))
  );
});
