/**
 * ملف: test/viewonce-1114.test.js
 * اختبارات 1.10.14: أمر `.شوف` صار أساسه كود المالك الجاهز —
 * فكّ أغلفة الاقتباس (ephemeralMessage/viewOnceMessage/V2/V2Extension) ثم
 * downloadMediaMessage({ key: { remoteJid, id, participant }, message: q }, 'buffer', {},
 * { logger, reuploadRequest }) وإرسال صورة/فيديو/صوت لنفس المحادثة،
 * والنسخة الملتقطة (ViewOnceVault) تبقى احتياطًا إذا فشل التنزيل المباشر.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ViewOnceVault } from '../src/lib/viewonce-runtime.js';
import { imageCommands, openedMediaOf, openQuotedWithBaileys, unwrapQuotedForOpen } from '../src/plugins/images.js';

const MEDIA = {
  mimetype: 'image/jpeg',
  caption: 'عرض مرة واحدة',
  viewOnce: true,
  url: 'https://mmg.whatsapp.net/abc',
  directPath: '/v/t62/abc',
  mediaKey: Buffer.alloc(32, 5),
  fileLength: '3'
};

const VIDEO = {
  mimetype: 'video/mp4',
  caption: 'فيديو عرض',
  viewOnce: true,
  url: 'https://mmg.whatsapp.net/video',
  directPath: '/v/t62/video',
  mediaKey: Buffer.alloc(32, 6)
};

const AUDIO = {
  mimetype: 'audio/ogg; codecs=opus',
  ptt: true,
  viewOnce: true,
  url: 'https://mmg.whatsapp.net/audio',
  directPath: '/v/t62/audio',
  mediaKey: Buffer.alloc(32, 7)
};

function makeCtx({ vault, quotedRaw, quotedId = 'Q1', quotedParticipant = '967711111111@s.whatsapp.net', isOwner = true, sock = {} } = {}) {
  const calls = [];
  const ctx = {
    jid: 'c@s.whatsapp.net',
    sender: 'owner@s.whatsapp.net',
    isOwner,
    quotedParticipant,
    logger: { error() {}, warn() {}, debug() {}, info() {} },
    sock,
    quoted: quotedRaw ? {} : null,
    quotedRaw,
    quotedId,
    args: [],
    rest: '',
    runtime: vault ? { viewOnceVault: vault } : undefined,
    reply: async (text) => calls.push({ type: 'text', text: String(text) }),
    sendImage: async (buffer, caption, mimetype, opts) => calls.push({ type: 'image', buffer, caption, mimetype, opts }),
    sendVideo: async (buffer, caption, mimetype, opts) => calls.push({ type: 'video', buffer, caption, mimetype, opts }),
    sendAudio: async (buffer, mimetype, opts) => calls.push({ type: 'audio', buffer, mimetype, opts }),
    downloadMedia: async () => ({ buffer: null, tooBig: false, error: 'expired', reason: 'missing_media_key' })
  };
  return { ctx, calls };
}

test('1.10.14: unwrapQuotedForOpen يفكّ كل الأغلفة حتى المحتوى الداخلي', () => {
  const nested = {
    ephemeralMessage: {
      message: {
        viewOnceMessageV2Extension: {
          message: { viewOnceMessage: { message: { imageMessage: MEDIA } } }
        }
      }
    }
  };
  const q = unwrapQuotedForOpen(nested);
  assert.deepEqual(q, { imageMessage: MEDIA });
  const info = openedMediaOf(nested);
  assert.equal(info.kind, 'image');
  assert.deepEqual(info.media, MEDIA);
  assert.equal(openedMediaOf({ conversation: 'hi' }).kind, null);
});

test('1.10.14: openQuotedWithBaileys ينادي downloadMediaMessage بمفتاح الاقتباس والرسالة المقشّرة', async () => {
  const seen = [];
  const logger = { info() {}, warn() {}, debug() {}, error() {} };
  const reupload = async () => {};
  const res = await openQuotedWithBaileys({
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: MEDIA } } },
    jid: 'c@s.whatsapp.net',
    stanzaId: 'STZ1',
    participant: '967711111111@s.whatsapp.net',
    updateMedia: reupload,
    logger,
    downloadMedia: async (msgObj, type, options, ctxOpts) => {
      seen.push({ msgObj, type, options, ctxOpts });
      return Buffer.from([1, 2, 3]);
    }
  });
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].msgObj.key, {
    remoteJid: 'c@s.whatsapp.net',
    id: 'STZ1',
    participant: '967711111111@s.whatsapp.net'
  });
  assert.deepEqual(seen[0].msgObj.message, { imageMessage: MEDIA });
  assert.equal(seen[0].type, 'buffer');
  assert.deepEqual(seen[0].options, {});
  assert.equal(seen[0].ctxOpts.logger, logger);
  assert.equal(seen[0].ctxOpts.reuploadRequest, reupload);
  assert.equal(res.kind, 'image');
  assert.deepEqual(res.buffer, Buffer.from([1, 2, 3]));
  assert.equal(res.caption, 'عرض مرة واحدة');
  assert.equal(res.mimetype, 'image/jpeg');
});

test('1.10.14: openQuotedWithBaileys يمرّر لوجرًا آمنًا إذا غاب logger (Baileys يقرأ ctx.logger.info)', async () => {
  const seen = [];
  await openQuotedWithBaileys({
    quotedRaw: { videoMessage: VIDEO },
    jid: 'c@s.whatsapp.net',
    stanzaId: 'STZ2',
    participant: undefined,
    downloadMedia: async (msgObj, type, options, ctxOpts) => {
      seen.push(ctxOpts);
      return Buffer.from([9]);
    }
  });
  assert.equal(typeof seen[0].logger.info, 'function');
  assert.equal('reuploadRequest' in seen[0], false);
});

test('1.10.14: .شوف يستخدم downloadMediaMessage مباشرة ويرسل الصورة بلا اقتباس', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  const directCalls = [];
  let downloadForReplyCalls = 0;
  const vault = new ViewOnceVault({
    sock: { user: { id: 'bot@s.whatsapp.net' }, updateMediaMessage: async () => ({}) },
    cfg: { limits: { maxMediaBytes: 100000 } },
    downloadMedia: async (msgObj, type, options, ctxOpts) => {
      directCalls.push({ msgObj, type, options, ctxOpts });
      return Buffer.from([7, 8, 9]);
    },
    downloadContent: async () => {
      throw new Error('should not reach downloadContentFromMessage');
    }
  });
  const realDownloadForReply = vault.downloadForReply.bind(vault);
  vault.downloadForReply = async (c) => {
    downloadForReplyCalls += 1;
    return realDownloadForReply(c);
  };
  const { ctx, calls } = makeCtx({
    vault,
    sock: { updateMediaMessage: async () => ({}) },
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: { ...MEDIA, caption: 'من الرسالة' } } } }
  });
  await cmd.run(ctx);
  assert.equal(directCalls.length, 1);
  assert.equal(directCalls[0].msgObj.key.id, 'Q1');
  assert.equal(directCalls[0].msgObj.key.remoteJid, 'c@s.whatsapp.net');
  assert.equal(directCalls[0].msgObj.key.participant, '967711111111@s.whatsapp.net');
  assert.equal(typeof directCalls[0].ctxOpts.reuploadRequest, 'function');
  assert.equal(downloadForReplyCalls, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'image');
  assert.deepEqual(calls[0].buffer, Buffer.from([7, 8, 9]));
  assert.equal(calls[0].caption, 'من الرسالة');
  assert.equal(calls[0].mimetype, 'image/jpeg');
  assert.deepEqual(calls[0].opts, { quoted: null });
});

test('1.10.14: .شوف يرسل الفيديو، والصوت يرسل بـptt وميم تايب', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  const videoVault = new ViewOnceVault({
    sock: {},
    cfg: { limits: { maxMediaBytes: 100000 } },
    downloadMedia: async () => Buffer.from([1, 2]),
    downloadContent: async () => {
      throw new Error('no');
    }
  });
  const v = makeCtx({ vault: videoVault, quotedRaw: { viewOnceMessageV2: { message: { videoMessage: VIDEO } } } });
  await cmd.run(v.ctx);
  assert.equal(v.calls.length, 1);
  assert.equal(v.calls[0].type, 'video');
  assert.equal(v.calls[0].mimetype, 'video/mp4');
  assert.equal(v.calls[0].caption, 'فيديو عرض');

  const audioVault = new ViewOnceVault({
    sock: {},
    cfg: { limits: { maxMediaBytes: 100000 } },
    downloadMedia: async () => Buffer.from([3, 4]),
    downloadContent: async () => {
      throw new Error('no');
    }
  });
  const a = makeCtx({ vault: audioVault, quotedRaw: { viewOnceMessageV2Extension: { message: { audioMessage: AUDIO } } } });
  await cmd.run(a.ctx);
  assert.equal(a.calls.length, 1);
  assert.equal(a.calls[0].type, 'audio');
  assert.equal(a.calls[0].mimetype, 'audio/ogg; codecs=opus');
  assert.deepEqual(a.calls[0].opts, { quoted: null, ptt: true });
});

test('1.10.14: إذا فشل downloadMediaMessage يرجع للنسخة الملتقطة (احتياط)', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  let attempts = 0;
  const vault = new ViewOnceVault({
    sock: {},
    cfg: { limits: { maxMediaBytes: 100000 } },
    downloadMedia: async () => {
      attempts += 1;
      throw new Error('410 gone');
    },
    downloadContent: async () => {
      throw new Error('Cannot derive from empty media key');
    }
  });
  // نزرع نسخة ملتقطة كأنها وصلت لحظة وصول «العرض مرة واحدة»
  vault.cache.set('Q_CAPTURED', { buffer: Buffer.from([4, 4, 4]), kind: 'image', mimetype: 'image/jpeg', caption: 'ملتقطة' });
  const { ctx, calls } = makeCtx({
    vault,
    quotedId: 'Q_CAPTURED',
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: { ...MEDIA, mediaKey: Buffer.alloc(0) } } } }
  });
  await cmd.run(ctx);
  assert.equal(attempts, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'image');
  assert.deepEqual(calls[0].buffer, Buffer.from([4, 4, 4]));
  assert.equal(calls[0].caption, 'ملتقطة');
});
