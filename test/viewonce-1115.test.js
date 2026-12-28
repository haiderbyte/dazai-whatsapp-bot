/**
 * test/viewonce-1115.test.js
 * 1.11.5: إصلاح التقاط الوسائط التي وصلت بشكل غير متوقع:
 *   - البحث عن أي صورة/فيديو/صوت/ملصق/مستند في أي عمق داخل الرسالة
 *     (أغلفة غير معروفة أو متداخلة) لا المستوى الأول فقط.
 *   - حفظ المعرّف من key.id ومن stanzaId في contextInfo أو messageContextInfo.
 *   - دعم عنصر upsert يكون المحتوى فيه داخل msg / msg.message.
 *   - رسالة الرد التي تقتبس صورة (مثل .شوف) لا تمسح حالة الصورة الملتقطة.
 *   - التشخيص يعرض شكل الرسالة الخام (shape) ونوع الـ upsert (type).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ViewOnceVault } from '../src/lib/viewonce-runtime.js';
import { seeCommand } from '../src/plugins/see.js';

async function* chunks(...parts) {
  for (const p of parts) yield p;
}

function media(over = {}) {
  return {
    mimetype: 'image/jpeg',
    caption: 'صورة عميقة',
    url: 'https://mmg.whatsapp.net/x',
    directPath: '/v/t62/x',
    mediaKey: Buffer.alloc(32, 2),
    fileLength: '3',
    ...over
  };
}

function makeVault({ bytes = Buffer.from([4, 4]), fail = false } = {}) {
  return new ViewOnceVault({
    sock: { user: { id: '967778668253:12@s.whatsapp.net' } },
    cfg: { limits: { maxMediaBytes: 100000 }, version: '1.11.5' },
    downloadContent: async () => {
      if (fail) throw new Error('Cannot derive from empty media key');
      return chunks(bytes);
    },
    downloadMedia: async () => {
      throw new Error('should not reach downloadMediaMessage');
    }
  });
}

test('1.11.5: يلتقط صورة داخل غلاف غير معروف مع messageContextInfo ويسجّل الشكل والنوع', async () => {
  const vault = makeVault(Buffer.from([7, 7]));
  await vault.onUpsert({
    messages: [
      {
        key: { remoteJid: 'c@s.whatsapp.net', id: 'DEEP_IMG_1', fromMe: false },
        message: {
          messageContextInfo: { deviceListMetadataVersion: 2, messageSecret: Buffer.alloc(32, 1) },
          botInvokeMessage: { message: { imageMessage: media() } }
        }
      }
    ],
    type: 'notify'
  });
  const captured = vault.getCaptured('DEEP_IMG_1');
  assert.ok(captured?.buffer);
  assert.equal(captured.kind, 'image');
  assert.equal(captured.mimetype, 'image/jpeg');
  const seen = vault.seenInfo('DEEP_IMG_1');
  assert.equal(seen.status, 'captured');
  assert.equal(seen.type, 'notify');
  assert.ok(seen.shape.includes('botInvokeMessage'));
  assert.ok(seen.shape.includes('botInvokeMessage.message.imageMessage'));
});

test('1.11.5: يحفظ المعرّف من stanzaId داخل messageContextInfo ومن contextInfo', async () => {
  const vault = makeVault(Buffer.from([8, 8]));
  await vault.onUpsert({
    messages: [
      {
        key: { remoteJid: 'g@g.us', id: 'MCTX_IMG_1', fromMe: true },
        message: {
          messageContextInfo: { stanzaId: 'MCTX_STZ_1' },
          wrapper: { inner: { imageMessage: media() } }
        }
      },
      {
        key: { remoteJid: 'g@g.us', id: 'CTX_IMG_1', fromMe: false },
        message: {
          wrapper: {
            message: { imageMessage: media({ contextInfo: { stanzaId: 'CTX_STZ_1' } }) }
          }
        }
      }
    ],
    type: 'append'
  });
  assert.ok(vault.getCaptured('MCTX_IMG_1')?.buffer);
  assert.ok(vault.getCaptured('MCTX_STZ_1')?.buffer);
  assert.ok(vault.getCaptured('CTX_IMG_1')?.buffer);
  assert.ok(vault.getCaptured('CTX_STZ_1')?.buffer);
});

test('1.11.5: يلتقط المحتوى لو وصل داخل msg أو msg.message بدل message', async () => {
  const vault = makeVault(Buffer.from([9, 9]));
  await vault.onUpsert({
    messages: [
      { msg: { key: { remoteJid: 'c@s.whatsapp.net', id: 'MSG_WRAP_1', fromMe: false }, message: { imageMessage: media() } } },
      { key: { remoteJid: 'c@s.whatsapp.net', id: 'MSG_WRAP_2', fromMe: false }, msg: { message: { imageMessage: media() } } }
    ],
    type: 'notify'
  });
  assert.equal(vault.getCaptured('MSG_WRAP_1')?.kind, 'image');
  assert.equal(vault.getCaptured('MSG_WRAP_2')?.kind, 'image');
});

test('1.11.5: رسالة الرد التي تقتبس الصورة لا تمسح حالتها الملتقطة', async () => {
  const vault = makeVault(Buffer.from([5, 5]));
  await vault.onUpsert({
    messages: [
      {
        key: { remoteJid: 'c@s.whatsapp.net', id: 'IMG_QUOTED_1', fromMe: false },
        message: { imageMessage: media() }
      },
      {
        key: { remoteJid: 'c@s.whatsapp.net', id: 'CMD_SEE_1', fromMe: false },
        message: {
          extendedTextMessage: {
            text: '.شوف',
            contextInfo: {
              stanzaId: 'IMG_QUOTED_1',
              participant: '967778668253@s.whatsapp.net',
              quotedMessage: { imageMessage: { mimetype: 'image/jpeg', mediaKey: Buffer.alloc(0) } }
            }
          }
        }
      }
    ],
    type: 'notify'
  });
  const seenImage = vault.seenInfo('IMG_QUOTED_1');
  assert.equal(seenImage.status, 'captured');
  assert.equal(seenImage.kind, 'image');
  assert.ok(vault.getCaptured('IMG_QUOTED_1')?.buffer);
  // ورسالة الأمر نفسها ما صارت alias للصورة
  const seenCmd = vault.seenInfo('CMD_SEE_1');
  assert.equal(seenCmd.status, 'no_media');
  assert.notEqual(vault.seenInfo('CMD_SEE_1').status, 'captured');
});

test('1.11.5: التشخيص يعرض shape ونوع الـ upsert للرسالة التي ما فيها وسائط', async () => {
  const vault = makeVault({ fail: true });
  await vault.onUpsert({
    messages: [
      {
        key: { remoteJid: 'c@s.whatsapp.net', id: 'NO_MEDIA_1', fromMe: false },
        message: { botInvokeMessage: { message: { conversation: 'مرحبا' } } }
      }
    ],
    type: 'notify'
  });
  assert.equal(vault.seenInfo('NO_MEDIA_1').status, 'no_media');
  assert.equal(vault.seenInfo('NO_MEDIA_1').reason, 'no_media_in_shape');
  const calls = [];
  await seeCommand.run({
    jid: 'c@s.whatsapp.net',
    sender: 'owner@s.whatsapp.net',
    isOwner: true,
    cfg: { limits: { maxMediaBytes: 100000 }, version: '1.11.5' },
    logger: { error() {}, warn() {}, debug() {}, info() {} },
    quotedRaw: { imageMessage: { mimetype: 'image/jpeg' } },
    quoted: { imageMessage: { mimetype: 'image/jpeg' } },
    quotedId: 'NO_MEDIA_1',
    runtime: { viewOnceVault: vault },
    getCapturedViewOnce: (id) => vault.getCaptured(id),
    reply: async (text) => calls.push({ type: 'text', text: String(text) }),
    sendImage: async () => {},
    sendVideo: async () => {},
    sendAudio: async () => {},
    downloadMedia: async () => ({ buffer: null, tooBig: false, error: 'expired', reason: 'missing_media_key' })
  });
  assert.equal(calls.length, 1);
  const text = calls[0].text;
  assert.ok(text.includes('status=no_media'));
  assert.ok(text.includes('reason=no_media_in_shape'));
  assert.ok(text.includes('raw: type=notify'));
  assert.ok(text.includes('shape=botInvokeMessage'));
  assert.ok(text.includes('botInvokeMessage.message.conversation'));
});
