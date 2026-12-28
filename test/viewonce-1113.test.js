/**
 * test/viewonce-1113.test.js
 * 1.11.3: اختبارات سلسلة التقاط `.شوف`:
 *   - onUpsert يلتقط صورة عادية fromMe=true ويُحلّ الرد عليها بالـ stanzaId (اقتباس بلا mediaKey).
 *   - يلتقط كل الوسائط (صورة/فيديو/صوت/ملصق/مستند) بغض النظر عن نوع upsert ومن أي مرسل.
 *   - تشخيص المالك: حجم المخزن + آخر 5 مفاتيح + هل onUpsert شاف الـ stanzaId،
 *     وتمييز «وصلت قبل تشغيل النسخة الجديدة» من «الالتقاط شافها وفشل تنزيلها».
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
    caption: 'صورة جديدة',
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
    cfg: { limits: { maxMediaBytes: 100000 }, version: '1.11.3' },
    downloadContent: async () => {
      if (fail) throw new Error('Cannot derive from empty media key');
      return chunks(bytes);
    },
    downloadMedia: async () => {
      throw new Error('should not reach downloadMediaMessage');
    }
  });
}

function seeCtx({ vault, quotedId, calls, quotedRaw }) {
  return {
    jid: 'c@s.whatsapp.net',
    sender: 'owner@s.whatsapp.net',
    isOwner: true,
    cfg: { limits: { maxMediaBytes: 100000 }, version: '1.11.3' },
    logger: { error() {}, warn() {}, debug() {}, info() {} },
    quotedRaw: quotedRaw || { imageMessage: { mimetype: 'image/jpeg' } },
    quoted: quotedRaw || { imageMessage: { mimetype: 'image/jpeg' } },
    quotedId,
    runtime: { viewOnceVault: vault },
    getCapturedViewOnce: (id) => vault.getCaptured(id),
    reply: async (text) => calls.push({ type: 'text', text: String(text) }),
    sendImage: async (buffer, caption, mimetype, opts) => calls.push({ type: 'image', buffer, caption, mimetype, opts }),
    sendVideo: async () => {},
    sendAudio: async () => {},
    downloadMedia: async () => ({ buffer: null, tooBig: false, error: 'expired', reason: 'missing_media_key' })
  };
}

test('1.11.3: onUpsert يلتقط صورة عادية fromMe=true والرد عليها بالـ stanzaId يرسلها', async () => {
  const vault = makeVault({ bytes: Buffer.from([7, 7]) });
  await vault.onUpsert({
    messages: [
      {
        key: { remoteJid: 'c@s.whatsapp.net', id: 'IMG_KEY_1', fromMe: true },
        message: { imageMessage: media({ contextInfo: { stanzaId: 'STZ_IMG_1' } }) }
      }
    ],
    type: 'notify'
  });
  assert.ok(vault.getCaptured('IMG_KEY_1')?.buffer);
  assert.ok(vault.getCaptured('STZ_IMG_1')?.buffer);
  assert.equal(vault.seenInfo('STZ_IMG_1')?.status, 'captured');

  const calls = [];
  await seeCommand.run(seeCtx({ vault, quotedId: 'STZ_IMG_1', calls }));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'image');
  assert.deepEqual(calls[0].buffer, Buffer.from([7, 7]));
  assert.equal(calls[0].caption, 'صورة جديدة');
});

test('1.11.3: يلتقط كل الوسائط (مستند/فيديو) مهما كان نوع upsert ومن أي مرسل', async () => {
  const vault = makeVault({ bytes: Buffer.from([1, 1]) });
  await vault.onUpsert({
    messages: [
      {
        key: { remoteJid: 'g@g.us', id: 'DOC_1', fromMe: false },
        message: {
          documentMessage: {
            mimetype: 'application/pdf',
            caption: 'ملف',
            url: 'https://mmg.whatsapp.net/d',
            directPath: '/v/t62/d',
            mediaKey: Buffer.alloc(32, 3),
            fileLength: '3'
          }
        }
      },
      { key: { remoteJid: 'g@g.us', id: 'IMG_X', fromMe: true }, message: { imageMessage: media() } }
    ],
    type: 'append'
  });
  assert.equal(vault.getCaptured('DOC_1')?.kind, 'document');
  assert.equal(vault.getCaptured('IMG_X')?.kind, 'image');

  await vault.onUpsert({
    messages: [
      { key: { remoteJid: 'g@g.us', id: 'VID_Z', fromMe: false }, message: { videoMessage: media({ mimetype: 'video/mp4' }) } }
    ],
    type: 'sync'
  });
  assert.equal(vault.getCaptured('VID_Z')?.kind, 'video');
});

test('1.11.3: تشخيص الفشل يعرض حجم المخزن وآخر 5 مفاتيح وهل شاف onUpsert الـ stanzaId', async () => {
  const vault = makeVault({ fail: true });
  vault.cache.set('KEEP_KEY_1', {
    buffer: Buffer.from([1]),
    kind: 'image',
    mimetype: 'image/jpeg',
    caption: '',
    msgId: 'KEEP_KEY_1',
    at: Date.now()
  });
  const calls = [];
  await seeCommand.run(
    seeCtx({
      vault,
      quotedId: 'MISSING_STZ_9',
      calls,
      quotedRaw: { imageMessage: { mimetype: 'image/jpeg' } }
    })
  );
  assert.equal(calls.length, 1);
  const text = calls[0].text;
  assert.ok(text.includes('تشخيص للمالك'));
  assert.ok(text.includes('vault: size=1'));
  assert.ok(text.includes('vault keys (آخر 5): KEEP_KEY_1'));
  assert.ok(text.includes('quoted MISSING_STZ_9: onUpsert ما شافها'));
  assert.ok(text.includes('الصورة وصلت قبل تشغيل النسخة الجديدة'));
});

test('1.11.3: إذا شاف onUpsert الرسالة وفشل تنزيلها يقول للمالك ذلك مع السبب', async () => {
  const vault = makeVault({ fail: true });
  await vault.onUpsert({
    messages: [
      { key: { remoteJid: 'c@s.whatsapp.net', id: 'SEEN_FAIL_1', fromMe: true }, message: { imageMessage: media() } }
    ],
    type: 'notify'
  });
  assert.equal(vault.seenInfo('SEEN_FAIL_1')?.status, 'failed');
  const calls = [];
  await seeCommand.run(
    seeCtx({
      vault,
      quotedId: 'SEEN_FAIL_1',
      calls,
      quotedRaw: { imageMessage: { mimetype: 'image/jpeg' } }
    })
  );
  assert.equal(calls.length, 1);
  const text = calls[0].text;
  assert.ok(text.includes('onUpsert شافها'));
  assert.ok(text.includes('status=failed'));
  assert.ok(text.includes('الالتقاط شاف الرسالة وقت وصولها لكن ما قدر ينزّل الوسائط'));
  assert.ok(!text.includes('قبل تشغيل النسخة الجديدة'));
});
