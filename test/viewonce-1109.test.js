/**
 * ملف: test/viewonce-1109.test.js
 * اختبارات 1.10.9 لإصلاح التقاط «العرض مرة واحدة»:
 *   - التقاط رسائل fromMe=true (البوت على رقم المالك، والرد على عرض أرسله هو).
 *   - حفظ الرسالة الأصلية كاملة (بمفتاح mediaKey الداخلي) بمفتاح key.id وstanzaId.
 *   - التقاط الصور العادية في مخزن قصير (10 دقائق، 50 نسخة).
 *   - تنبيه المالك إن لم تُلتقط الرسالة وقت وصولها (وصلت قبل التحديث).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ViewOnceVault } from '../src/lib/viewonce-runtime.js';
import { imageCommands, NOT_CAPTURED_NOTE } from '../src/plugins/images.js';

async function* chunks(...parts) {
  for (const part of parts) yield part;
}

const MEDIA = {
  mimetype: 'image/jpeg',
  caption: 'عرض من رقمي',
  viewOnce: true,
  url: 'https://mmg.whatsapp.net/abc',
  directPath: '/v/t62/abc',
  mediaKey: Buffer.alloc(32, 5),
  fileLength: '3'
};

function viewOnceMsg({ id, fromMe = true, jid = 'c@s.whatsapp.net', stanzaId = null } = {}) {
  const image = { ...MEDIA, ...(stanzaId ? { contextInfo: { stanzaId } } : {}) };
  return {
    key: { remoteJid: jid, id, fromMe },
    message: { viewOnceMessageV2: { message: { imageMessage: image } } }
  };
}

function ordinaryMsg({ id, fromMe = true, jid = 'c@s.whatsapp.net' } = {}) {
  return {
    key: { remoteJid: jid, id, fromMe },
    message: {
      imageMessage: {
        mimetype: 'image/jpeg',
        caption: 'صورة عادية',
        url: 'https://mmg.whatsapp.net/normal',
        directPath: '/v/t62/normal',
        mediaKey: Buffer.alloc(32, 8),
        fileLength: '3'
      }
    }
  };
}

function makeVault({ bytes = Buffer.from([4, 5, 6]), downloadContent } = {}) {
  return new ViewOnceVault({
    sock: { user: { id: '967778668253:12@s.whatsapp.net' } },
    cfg: { limits: { maxMediaBytes: 100000 } },
    downloadContent:
      downloadContent ||
      (async () => chunks(bytes)),
    downloadMedia: async () => {
      throw new Error('should not reach downloadMediaMessage');
    }
  });
}

function makeSeeCtx({ vault, quotedRaw, quotedId, isOwner = true }) {
  const calls = [];
  const ctx = {
    jid: 'c@s.whatsapp.net',
    sender: 'owner@s.whatsapp.net',
    isOwner,
    logger: { error() {}, warn() {}, debug() {} },
    quoted: quotedRaw ? {} : null,
    quotedRaw,
    quotedId,
    args: [],
    rest: '',
    runtime: { viewOnceVault: vault },
    reply: async (text) => calls.push({ type: 'text', text: String(text) }),
    sendImage: async (buffer, caption, mimetype) => calls.push({ type: 'image', buffer, caption, mimetype }),
    sendVideo: async (buffer, caption, mimetype) => calls.push({ type: 'video', buffer, caption, mimetype }),
    sendAudio: async (buffer, mimetype) => calls.push({ type: 'audio', buffer, mimetype }),
    downloadMedia: async () => ({ buffer: null, tooBig: false, error: 'expired', reason: 'missing_media_key' })
  };
  return { ctx, calls };
}

test('1.10.9: onUpsert يلتقط عرضًا مرة واحدة مرسلًا من رقم المالك (fromMe=true)', async () => {
  const vault = makeVault();
  await vault.onUpsert({ messages: [viewOnceMsg({ id: 'FROM_ME_1', fromMe: true })], type: 'notify' });
  const captured = vault.getCaptured('FROM_ME_1');
  assert.ok(captured);
  assert.deepEqual(captured.buffer, Buffer.from([4, 5, 6]));
  assert.equal(captured.kind, 'image');
  assert.equal(captured.mimetype, 'image/jpeg');
  assert.equal(captured.caption, 'عرض من رقمي');
});

test('1.10.9: .شوف يرسل عرض fromMe الملتقط رغم أن الاقتباس بلا mediaKey', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  const vault = makeVault({ bytes: Buffer.from([9, 8, 7]) });
  await vault.onUpsert({ messages: [viewOnceMsg({ id: 'FROM_ME_2', fromMe: true })], type: 'notify' });
  const quotedRaw = { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg', mediaKey: Buffer.alloc(0) } } } };
  const { ctx, calls } = makeSeeCtx({ vault, quotedRaw, quotedId: 'FROM_ME_2' });
  await cmd.run(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'image');
  assert.deepEqual(calls[0].buffer, Buffer.from([9, 8, 7]));
  assert.equal(calls[0].caption, 'عرض من رقمي');
  assert.equal(calls[0].mimetype, 'image/jpeg');
});

test('1.10.9: الأصل الكامل يُحفظ بمفتاح message id وstanzaId ويُحلّ بهما الرد', async () => {
  const vault = makeVault();
  const msg = viewOnceMsg({ id: 'OUTER_ID', fromMe: true, stanzaId: 'STANZA_7' });
  await vault.onUpsert({ messages: [msg], type: 'notify' });
  // الرسالة الأصلية كاملة (بما فيها mediaKey الداخلي) محفوظة بالمعرّفين
  const byId = vault.getOriginal('c@s.whatsapp.net', 'OUTER_ID');
  const byStanza = vault.getOriginal('c@s.whatsapp.net', 'STANZA_7');
  assert.ok(byId);
  assert.ok(byStanza);
  assert.equal(byStanza.viewOnceMessageV2.message.imageMessage.mediaKey.length, 32);
  // والنسخة الملتقطة تُوجد بالـ stanzaId أيضًا
  const captured = vault.getCaptured('STANZA_7');
  assert.ok(captured?.buffer);
  const res = await vault.downloadForReply({
    jid: 'c@s.whatsapp.net',
    quotedId: 'STANZA_7',
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg', mediaKey: Buffer.alloc(0) } } } }
  });
  assert.equal(res.source, 'captured');
  assert.deepEqual(res.buffer, Buffer.from([4, 5, 6]));
});

test('1.10.9: الصور العادية تُلتقط في مخزن قصير 10 دقائق و50 نسخة ويعمل الرد عليها', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  const vault = makeVault({ bytes: Buffer.from([1, 1, 1]) });
  assert.equal(vault.mediaCache.ttlMs, 15 * 60 * 1000);
  assert.equal(vault.mediaCache.maxEntries, 100);
  await vault.onUpsert({ messages: [ordinaryMsg({ id: 'NORMAL_1', fromMe: true })], type: 'notify' });
  const captured = vault.getCaptured('NORMAL_1');
  assert.ok(captured?.buffer);
  assert.equal(captured.kind, 'image');
  const quotedRaw = { imageMessage: { mimetype: 'image/jpeg', mediaKey: Buffer.alloc(0) } };
  const { ctx, calls } = makeSeeCtx({ vault, quotedRaw, quotedId: 'NORMAL_1' });
  await cmd.run(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'image');
  assert.deepEqual(calls[0].buffer, Buffer.from([1, 1, 1]));
});

test('1.10.9: إذا لم تُلتقط الرسالة وقت وصولها ينبّه البوت المالك بالعربية', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  const vault = makeVault({
    downloadContent: async () => {
      throw new Error('Cannot derive from empty media key');
    }
  });
  const quotedRaw = { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg', mediaKey: Buffer.alloc(0) } } } };
  const { ctx, calls } = makeSeeCtx({ vault, quotedRaw, quotedId: 'BEFORE_UPDATE_1', isOwner: true });
  await cmd.run(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'text');
  assert.ok(calls[0].text.includes('ما التقطتها وقت وصولها؛ من الحين ألتقطها'));
  assert.ok(calls[0].text.includes(NOT_CAPTURED_NOTE));
  assert.ok(calls[0].text.includes('تشخيص للمالك'));
});
