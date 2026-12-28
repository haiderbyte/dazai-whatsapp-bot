/**
 * test/viewonce-1111.test.js
 * 1.11.2: التقاط وسائط الرسائل لحظة الوصول (صورة/فيديو/صوت/ملصق، من رقم المالك
 * أيضًا) وحفظها بالمعرّف وstanzaId في مخزن 15 دقيقة/100 نسخة، وحلّ `.شوف`/`.احفظ`
 * بالـ stanzaId بلا تنزيل حتى لو الاقتباس فارغ (missing_media_key).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ViewOnceVault } from '../src/lib/viewonce-runtime.js';
import { seeCommand } from '../src/plugins/see.js';
import { imageCommands } from '../src/plugins/images.js';

async function* chunks(...parts) {
  for (const p of parts) yield p;
}

const MEDIA = {
  image: { mimetype: 'image/jpeg', caption: 'صورة' },
  video: { mimetype: 'video/mp4', caption: 'فيديو' },
  audio: { mimetype: 'audio/ogg; codecs=opus', ptt: true },
  sticker: { mimetype: 'image/webp' }
};
for (const m of Object.values(MEDIA)) {
  Object.assign(m, {
    url: 'https://mmg.whatsapp.net/x',
    directPath: '/v/t62/x',
    mediaKey: Buffer.alloc(32, 1),
    fileLength: '3'
  });
}

function makeVault(bytes = Buffer.from([1, 2, 3]), onDownload = null) {
  return new ViewOnceVault({
    sock: { user: { id: '967778668253:12@s.whatsapp.net' } },
    cfg: { limits: { maxMediaBytes: 100000 } },
    downloadContent: async (media, type) => {
      if (onDownload) onDownload(media, type);
      return chunks(bytes);
    },
    downloadMedia: async () => {
      throw new Error('no downloadMediaMessage expected');
    }
  });
}

test('1.11.2: يلتقط الصورة والفيديو والصوت والملصق عند الوصول (fromMe مشمولة)', async () => {
  const vault = makeVault(Buffer.from([5, 5]));
  assert.equal(vault.mediaCache.ttlMs, 15 * 60 * 1000);
  assert.equal(vault.mediaCache.maxEntries, 100);
  const msgs = [
    { key: { remoteJid: 'g@g.us', id: 'VID_1', fromMe: true }, message: { videoMessage: MEDIA.video } },
    { key: { remoteJid: 'g@g.us', id: 'AUD_1', fromMe: false }, message: { audioMessage: MEDIA.audio } },
    { key: { remoteJid: 'g@g.us', id: 'STK_1', fromMe: true }, message: { stickerMessage: MEDIA.sticker } },
    { key: { remoteJid: 'g@g.us', id: 'IMG_1', fromMe: false }, message: { imageMessage: MEDIA.image } }
  ];
  await vault.onUpsert({ messages: msgs, type: 'notify' });
  assert.equal(vault.getCaptured('VID_1').kind, 'video');
  assert.equal(vault.getCaptured('AUD_1').kind, 'audio');
  assert.equal(vault.getCaptured('STK_1').kind, 'sticker');
  assert.equal(vault.getCaptured('STK_1').mimetype, 'image/webp');
  assert.equal(vault.getCaptured('IMG_1').kind, 'image');
});

test('1.11.2: يُحلّ بالـ stanzaId ويُفكّ deviceSentMessage لعرض مرة واحدة من رقم المالك', async () => {
  const vault = makeVault(Buffer.from([8, 8]));
  const msg = {
    key: { remoteJid: 'c@s.whatsapp.net', id: 'DS_1', fromMe: true },
    message: {
      deviceSentMessage: {
        destinationJid: 'c@s.whatsapp.net',
        message: { viewOnceMessageV2: { message: { imageMessage: { ...MEDIA.image, viewOnce: true } } } }
      }
    }
  };
  const vid = {
    key: { remoteJid: 'g@g.us', id: 'VID_2', fromMe: false },
    message: { videoMessage: { ...MEDIA.video, contextInfo: { stanzaId: 'STZ_VID_2' } } }
  };
  await vault.onUpsert({ messages: [msg, vid], type: 'notify' });
  assert.equal(vault.getCaptured('DS_1').kind, 'image');
  assert.equal(vault.getCaptured('STZ_VID_2').kind, 'video');
  assert.ok(vault.getOriginal('g@g.us', 'STZ_VID_2'));
});

test('1.11.2: .شوف يرسل الملتقط فورًا بلا تنزيل ولو الاقتباس فارغ تمامًا', async () => {
  let downloads = 0;
  const vault = makeVault(Buffer.from([9, 9]), () => { downloads += 1; });
  await vault.onUpsert({
    messages: [{ key: { remoteJid: 'c@s.whatsapp.net', id: 'IMG_1', fromMe: true }, message: { imageMessage: MEDIA.image } }],
    type: 'notify'
  });
  downloads = 0;
  const calls = [];
  await seeCommand.run({
    jid: 'c@s.whatsapp.net',
    sender: 'owner@s.whatsapp.net',
    isOwner: true,
    cfg: { limits: { maxMediaBytes: 100000 } },
    logger: { error() {}, warn() {}, debug() {}, info() {} },
    quotedRaw: { imageMessage: {} },
    quoted: { imageMessage: {} },
    quotedId: 'IMG_1',
    runtime: { viewOnceVault: vault },
    getCapturedViewOnce: (id) => vault.getCaptured(id),
    reply: async (text) => calls.push({ type: 'text', text: String(text) }),
    sendImage: async (buffer, caption, mimetype, opts) => calls.push({ type: 'image', buffer, caption, mimetype, opts }),
    sendVideo: async () => {},
    sendAudio: async () => {},
    downloadMedia: async () => {
      throw new Error('should not download');
    }
  });
  assert.equal(downloads, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'image');
  assert.deepEqual(calls[0].buffer, Buffer.from([9, 9]));
  assert.equal(calls[0].caption, 'صورة');
  assert.deepEqual(calls[0].opts, { quoted: null });
});

test('1.11.2: .احفظ يحفظ الملتقط بالـ stanzaId بلا تنزيل', async () => {
  const cmd = imageCommands.find((c) => c.id === 'saveImage');
  const vault = makeVault(Buffer.from([6, 6]));
  await vault.onUpsert({
    messages: [{ key: { remoteJid: 'c@s.whatsapp.net', id: 'SAVE_1', fromMe: false }, message: { videoMessage: MEDIA.video } }],
    type: 'notify'
  });
  let saved = null;
  await cmd.run({
    jid: 'c@s.whatsapp.net',
    sender: 'owner@s.whatsapp.net',
    isOwner: true,
    rest: 'مقطعي',
    args: ['مقطعي'],
    quoted: { videoMessage: {} },
    quotedRaw: { videoMessage: {} },
    quotedId: 'SAVE_1',
    runtime: { viewOnceVault: vault },
    getCapturedViewOnce: (id) => vault.getCaptured(id),
    images: {
      save: (name, buffer, meta) => {
        saved = { name, buffer, meta };
        return { ok: true };
      }
    },
    downloadMedia: async () => {
      throw new Error('should not download');
    },
    reply: async () => {},
    panel: async () => {}
  });
  assert.ok(saved);
  assert.equal(saved.name, 'مقطعي');
  assert.deepEqual(saved.buffer, Buffer.from([6, 6]));
  assert.equal(saved.meta.mimetype, 'video/mp4');
});
