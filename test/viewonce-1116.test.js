/**
 * test/viewonce-1116.test.js
 * 1.11.6: `.شوف` يعمل على الوسائط المرسلة من رقم المالك نفسه (fromMe) التي يعطيها
 * واتساب للأجهزة المرتبطة فاضية (بلا mediaKey/رابط/ملف):
 *   - الالتقاط يسجّل الشكل ويجرّب updateMediaMessage + downloadMediaMessage ثم
 *     يطلب من الهاتف إعادة الإرسال (requestPlaceholderResend/fetchMessageHistory).
 *   - `.شوف` ينادي recoverFromMe: يحمّل من loadMessage إن وُجد، أو ينتظر النسخة
 *     المعاد إرسالها عبر messages.upsert أو messaging-history.set.
 *   - إن فشلت كل الطرق يرد بنص عربي يشرح السبب بدقة (وللمالك التشخيص ومحاولات recovery).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ViewOnceVault } from '../src/lib/viewonce-runtime.js';
import { seeCommand, FROM_ME_EMPTY_TEXT } from '../src/plugins/see.js';

async function* chunks(...parts) {
  for (const p of parts) yield p;
}

function fullMedia(over = {}) {
  return {
    mimetype: 'image/jpeg',
    caption: 'من رقمي',
    url: 'https://mmg.whatsapp.net/x',
    directPath: '/v/t62/x',
    mediaKey: Buffer.alloc(32, 2),
    fileLength: '3',
    viewOnce: true,
    ...over
  };
}

function emptyViewOnce(id, jid = 'c@s.whatsapp.net') {
  return {
    key: { remoteJid: jid, id, fromMe: true },
    message: { viewOnceMessageV2: { message: { imageMessage: {} } } }
  };
}

function makeVault({ sock = {}, bytes = Buffer.from([3, 3]), downloadMedia = null } = {}) {
  return new ViewOnceVault({
    sock: { user: { id: '967778668253:12@s.whatsapp.net' }, ...sock },
    cfg: { limits: { maxMediaBytes: 100000 }, version: '1.11.6' },
    downloadContent: async (media) => {
      if (!media?.mediaKey?.length) throw new Error('Cannot derive from empty media key');
      return chunks(bytes);
    },
    downloadMedia:
      downloadMedia ||
      (async () => {
        throw new Error('no downloadMediaMessage');
      })
  });
}

function makeCtx(vault, calls, over = {}) {
  return {
    jid: 'c@s.whatsapp.net',
    sender: '967778668253@s.whatsapp.net',
    isOwner: true,
    quotedFromMe: true,
    quotedId: null,
    quotedRaw: null,
    quoted: null,
    cfg: { limits: { maxMediaBytes: 100000 }, version: '1.11.6' },
    logger: { error() {}, warn() {}, debug() {}, info() {} },
    runtime: { viewOnceVault: vault },
    getCapturedViewOnce: (id) => vault.getCaptured(id),
    reply: async (text) => calls.push({ type: 'text', text: String(text) }),
    sendImage: async (buffer, caption, mimetype, opts) => calls.push({ type: 'image', buffer, caption, mimetype, opts }),
    sendVideo: async (buffer, caption) => calls.push({ type: 'video', buffer, caption }),
    sendAudio: async (buffer) => calls.push({ type: 'audio', buffer }),
    downloadMedia: async () => ({ buffer: null, error: 'failed', reason: 'not_used' }),
    ...over
  };
}

test('1.11.6: fromMe عرض مرة واحدة فاضي وقت الوصول يطلب إعادة إرسال من الهاتف ثم يلتقط النسخة المعاد إرسالها', async () => {
  const asks = [];
  const vault = makeVault({
    sock: {
      requestPlaceholderResend: async (key) => {
        asks.push(key);
        return 'REQ_1';
      }
    }
  });
  await vault.onUpsert({ messages: [emptyViewOnce('FM_1')], type: 'notify' });
  assert.equal(asks.length, 1);
  assert.equal(asks[0].id, 'FM_1');
  assert.equal(asks[0].fromMe, true);
  assert.equal(vault.messageIdForRequest('REQ_1'), 'FM_1');
  const rec = vault.recoveryOf('FM_1');
  assert.ok(rec);
  assert.ok(rec.attempts.includes('resend_requested:REQ_1'));
  assert.equal(vault.seenInfo('FM_1').status, 'recovering');
  assert.equal(vault.getCaptured('FM_1'), null);
  // الهاتف استجاب وأعاد إرسال الرسالة كاملة بنفس المعرّف
  await vault.onUpsert({
    messages: [{ key: { remoteJid: 'c@s.whatsapp.net', id: 'FM_1', fromMe: true }, message: { viewOnceMessageV2: { message: { imageMessage: fullMedia() } } } }],
    type: 'notify'
  });
  const captured = vault.getCaptured('FM_1');
  assert.ok(captured?.buffer);
  assert.equal(captured.kind, 'image');
  assert.equal(vault.seenInfo('FM_1').status, 'captured');
});

test('1.11.6: onHistory يلتقط فقط الرسائل المنتظرة ولا يملأ المخزن بوسائط قديمة', async () => {
  const vault = makeVault({
    sock: { requestPlaceholderResend: async () => 'REQ_2' }
  });
  await vault.onUpsert({ messages: [emptyViewOnce('FM_2')], type: 'notify' });
  const count = await vault.onHistory({
    messages: [
      { key: { remoteJid: 'c@s.whatsapp.net', id: 'OLD_MEDIA', fromMe: false }, message: { imageMessage: fullMedia({ viewOnce: false }) } },
      { key: { remoteJid: 'c@s.whatsapp.net', id: 'FM_2', fromMe: true }, message: { viewOnceMessageV2: { message: { imageMessage: fullMedia() } } } }
    ],
    type: 'history'
  });
  assert.equal(count, 1);
  assert.ok(vault.getCaptured('FM_2')?.buffer);
  assert.equal(vault.getCaptured('OLD_MEDIA'), null);
});

test('1.11.6: .شوف على رسالة fromMe فاضية ينتظر النسخة المعاد إرسالها من الهاتف ويرسلها', async () => {
  const vault = makeVault({
    sock: { requestPlaceholderResend: async () => 'REQ_3' }
  });
  await vault.onUpsert({ messages: [emptyViewOnce('FM_3')], type: 'notify' });
  const calls = [];
  // الهاتف يعيد إرسال الرسالة كاملة بعد لحظة (تجي في messages.upsert)
  setTimeout(() => {
    vault
      .onUpsert({
        messages: [{ key: { remoteJid: 'c@s.whatsapp.net', id: 'FM_3', fromMe: true }, message: { viewOnceMessageV2: { message: { imageMessage: fullMedia() } } } }],
        type: 'notify'
      })
      .catch(() => {});
  }, 80);
  await seeCommand.run(makeCtx(vault, calls, { quotedId: 'FM_3', quotedRaw: { viewOnceMessageV2: { message: { imageMessage: {} } } } }));
  const img = calls.find((c) => c.type === 'image');
  assert.ok(img, `expected image, got ${JSON.stringify(calls.map((c) => c.type))}`);
  assert.deepEqual(img.buffer, Buffer.from([3, 3]));
  assert.equal(img.caption, 'من رقمي');
  assert.deepEqual(img.opts, { quoted: null });
});

test('1.11.6: .شوف يحمّل الرسالة من loadMessage لو السوكت يرجعها كاملة', async () => {
  const loadedMsg = {
    key: { remoteJid: 'c@s.whatsapp.net', id: 'FM_4', fromMe: true },
    message: { viewOnceMessageV2: { message: { imageMessage: fullMedia() } } }
  };
  const vault = makeVault({
    sock: { loadMessage: async (jid, id) => (id === 'FM_4' ? loadedMsg : null) }
  });
  await vault.onUpsert({ messages: [emptyViewOnce('FM_4')], type: 'notify' });
  assert.equal(vault.getCaptured('FM_4'), null);
  const calls = [];
  await seeCommand.run(makeCtx(vault, calls, { quotedId: 'FM_4', quotedRaw: { viewOnceMessageV2: { message: { imageMessage: {} } } } }));
  const img = calls.find((c) => c.type === 'image');
  assert.ok(img);
  assert.deepEqual(img.buffer, Buffer.from([3, 3]));
  assert.ok(vault.recoveryOf('FM_4').attempts.includes('loaded_ok'));
});

test('1.11.6: recoverFromMe يستخدم updateMediaMessage + إعادة التنزيل لو الوسائط فيها mediaKey', async () => {
  let updated = false;
  const vault = makeVault({
    sock: {
      updateMediaMessage: async () => {
        updated = true;
        return {};
      }
    },
    downloadContent: undefined,
    downloadMedia: async () => {
      if (!updated) throw new Error('expired');
      return Buffer.from([6, 6]);
    }
  });
  // نستبدل downloadContent يدويًا: يفشل أول مرة ثم ينجح بعد updateMediaMessage
  vault.downloadContent = async (media) => {
    if (!media?.mediaKey?.length || !updated) throw new Error('Cannot derive from empty media key');
    return chunks(Buffer.from([6, 6]));
  };
  await vault.onUpsert({
    messages: [{ key: { remoteJid: 'c@s.whatsapp.net', id: 'FM_5', fromMe: true }, message: { viewOnceMessageV2: { message: { imageMessage: fullMedia() } } } }],
    type: 'notify'
  });
  // الالتقاط العادي أو الاستعادة يجب أن يستدعي updateMediaMessage وينجح
  const captured = vault.getCaptured('FM_5');
  assert.ok(updated, 'expected updateMediaMessage to be called');
  assert.ok(captured?.buffer);
});

test('1.11.6: .شوف على رسالة fromMe فاضية بلا أي استعادة يرد بالنص الخاص (وللمالك يشخّص المحاولات)', async () => {
  const vault = makeVault({ sock: {} });
  await vault.onUpsert({ messages: [emptyViewOnce('FM_6')], type: 'notify' });
  const calls = [];
  await seeCommand.run(makeCtx(vault, calls, { quotedId: 'FM_6', quotedRaw: { viewOnceMessageV2: { message: { imageMessage: {} } } } }));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'text');
  assert.ok(calls[0].text.startsWith(FROM_ME_EMPTY_TEXT));
  assert.ok(calls[0].text.includes('reason: missing_media_key'));
  assert.ok(calls[0].text.includes('fromMe: نعم'));
  assert.ok(calls[0].text.includes('recovery:'));

  // لغير المالك: النص فقط بلا تشخيص
  const calls2 = [];
  await seeCommand.run(makeCtx(vault, calls2, { isOwner: false, quotedId: 'FM_6', quotedRaw: { viewOnceMessageV2: { message: { imageMessage: {} } } } }));
  assert.equal(calls2.length, 1);
  assert.equal(calls2[0].text, FROM_ME_EMPTY_TEXT);
});
