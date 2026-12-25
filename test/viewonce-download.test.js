/**
 * ملف: test/viewonce-download.test.js
 * اختبارات 1.9.1: اختيار مفتاح الرسالة الأصلية لتنزيل وسائط «العرض مرة واحدة»
 *         (من الرسالة المردود عليها لا رسالة الأمر)، وإعادة المحاولة عبر
 *         updateMediaMessage، ورسالة «انتهت صلاحيتها» الواضحة.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VIEW_ONCE_TYPES,
  unwrapViewOnce,
  isViewOnceWrapper,
  buildQuotedMediaTarget,
  buildOwnMediaTarget,
  mediaLooksExpired
} from '../src/lib/viewonce.js';
import { downloadTargetMedia } from '../src/lib/media-download.js';
import { buildRegistry } from '../src/commands/index.js';
import { mediaDownloadErrorText } from '../src/plugins/images.js';

const IMG = {
  imageMessage: {
    mimetype: 'image/jpeg',
    caption: 'سر',
    url: 'https://mmg.whatsapp.net/abc',
    directPath: '/v/t62/abc',
    mediaKey: 'KEY123',
    fileLength: '1200'
  }
};

test('buildQuotedMediaTarget يبني المفتاح من الرسالة المردود عليها لا من رسالة الأمر', () => {
  const quotedMessage = { viewOnceMessageV2: { message: IMG } };
  const target = buildQuotedMediaTarget({
    jid: 'group@g.us',
    quotedMessage,
    quotedId: 'ORIGINAL_MSG_ID',
    quotedParticipant: 'sender@s.whatsapp.net',
    fromMe: false
  });
  assert.ok(target);
  assert.equal(target.key.id, 'ORIGINAL_MSG_ID');
  assert.equal(target.key.remoteJid, 'group@g.us');
  assert.equal(target.key.participant, 'sender@s.whatsapp.net');
  assert.equal(target.key.fromMe, false);
  assert.equal(target.viewOnce, true);
  // الرسالة الأصلية تبقى بغلافها، والداخلية مفكوكة
  assert.equal(isViewOnceWrapper(target.message), true);
  assert.equal(target.message.viewOnceMessageV2.message.imageMessage.caption, 'سر');
  assert.equal(target.inner.imageMessage.caption, 'سر');
  assert.equal(target.mediaKey, 'imageMessage');
  assert.equal(target.media.fileLength, '1200');

  // كل أغلفة العرض مرة واحدة الثلاثة تُفك بشكل صحيح
  for (const type of VIEW_ONCE_TYPES) {
    const t = buildQuotedMediaTarget({
      jid: 'chat@s.whatsapp.net',
      quotedMessage: { [type]: { message: { videoMessage: { mimetype: 'video/mp4', url: 'u' } } } },
      quotedId: `id_${type}`
    });
    assert.ok(t);
    assert.equal(t.viewOnce, true);
    assert.equal(t.key.id, `id_${type}`);
    assert.equal(t.inner.videoMessage.mimetype, 'video/mp4');
  }

  // بلا معرّف الرسالة الأصلية لا نخمّن مفتاحًا (لا نستخدم مفتاح رسالة الأمر)
  assert.equal(
    buildQuotedMediaTarget({ jid: 'chat@s.whatsapp.net', quotedMessage, quotedId: null }),
    null
  );
  // رسالة بلا وسائط
  assert.equal(
    buildQuotedMediaTarget({
      jid: 'chat@s.whatsapp.net',
      quotedMessage: { extendedTextMessage: { text: 'كلام' } },
      quotedId: 'x'
    }),
    null
  );
});

test('buildOwnMediaTarget لرسالة العرض مرة واحدة الواردة نفسها', () => {
  const target = buildOwnMediaTarget({
    key: { remoteJid: 'chat@s.whatsapp.net', id: 'INCOMING_ID', fromMe: false },
    message: { viewOnceMessageV2Extension: { message: IMG } }
  });
  assert.ok(target);
  assert.equal(target.key.id, 'INCOMING_ID');
  assert.equal(target.viewOnce, true);
  assert.equal(target.media.caption, 'سر');
  assert.equal(buildOwnMediaTarget({ key: null, message: IMG }), null);
  assert.equal(buildOwnMediaTarget({ key: { id: 'x' }, message: { extendedTextMessage: {} } }), null);
});

test('mediaLooksExpired يكتشف الوسائط التي فقدت رابطها ومفتاحها (عرض مرة واحدة منتهي)', () => {
  const live = buildQuotedMediaTarget({
    jid: 'c@s.whatsapp.net',
    quotedMessage: { viewOnceMessageV2: { message: IMG } },
    quotedId: 'id1'
  });
  assert.equal(mediaLooksExpired(live), false);
  const gone = buildQuotedMediaTarget({
    jid: 'c@s.whatsapp.net',
    quotedMessage: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg' } } } },
    quotedId: 'id2'
  });
  assert.equal(mediaLooksExpired(gone), true);
  assert.equal(mediaLooksExpired(null), true);
});

test('downloadTargetMedia: نجاح مباشر بلا updateMedia', async () => {
  const target = buildQuotedMediaTarget({
    jid: 'c@s.whatsapp.net',
    quotedMessage: { viewOnceMessageV2: { message: IMG } },
    quotedId: 'ORIG_ID',
    quotedParticipant: 'p@s.whatsapp.net'
  });
  const seen = [];
  let updateCalled = false;
  const res = await downloadTargetMedia({
    target,
    download: async (waMessage) => {
      seen.push(waMessage);
      return Buffer.from([1, 2, 3]);
    },
    updateMedia: async () => {
      updateCalled = true;
      return null;
    },
    maxBytes: 10_000
  });
  assert.equal(res.error, null);
  assert.equal(res.tooBig, false);
  assert.deepEqual(res.buffer, Buffer.from([1, 2, 3]));
  assert.equal(updateCalled, false);
  assert.equal(seen.length, 1);
  // المفتاح الممرّر للتنزيل هو مفتاح الرسالة المردود عليها نفسها
  assert.equal(seen[0].key.id, 'ORIG_ID');
  assert.equal(seen[0].key.participant, 'p@s.whatsapp.net');
  assert.equal(isViewOnceWrapper(seen[0].message), true);
});

test('downloadTargetMedia: فشل أول ثم updateMediaMessage ثم نجاح (العرض مرة واحدة)', async () => {
  const target = buildQuotedMediaTarget({
    jid: 'c@s.whatsapp.net',
    quotedMessage: { viewOnceMessageV2: { message: IMG } },
    quotedId: 'ORIG_ID',
    quotedParticipant: 'sender@s.whatsapp.net'
  });
  let downloads = 0;
  const updateInputs = [];
  const res = await downloadTargetMedia({
    target,
    download: async (waMessage) => {
      downloads += 1;
      if (downloads === 1) throw new Error('media_unavailable');
      // المحاولة الثانية تستقبل الرسالة المحدّثة من updateMediaMessage
      assert.equal(waMessage.key.id, 'ORIG_ID');
      assert.equal(waMessage.message.imageMessage.caption, 'سر');
      return Buffer.from([9, 8, 7]);
    },
    updateMedia: async (waMessage) => {
      updateInputs.push(waMessage);
      return {
        key: waMessage.key,
        message: { imageMessage: { ...IMG.imageMessage, url: 'https://mmg.whatsapp.net/fresh' } }
      };
    },
    maxBytes: 10_000
  });
  assert.equal(res.error, null);
  assert.deepEqual(res.buffer, Buffer.from([9, 8, 7]));
  assert.equal(downloads, 2);
  assert.equal(updateInputs.length, 1);
  assert.equal(updateInputs[0].key.id, 'ORIG_ID');
  assert.equal(updateInputs[0].key.participant, 'sender@s.whatsapp.net');
  // updateMediaMessage يُستدعى بالمحتوى مفكوك الغلاف
  assert.equal(updateInputs[0].message.viewOnceMessageV2, undefined);
  assert.equal(updateInputs[0].message.imageMessage.caption, 'سر');
});

test('downloadTargetMedia: منتهية أو فشل updateMedia يرجع expired واضحًا', async () => {
  const expired = buildQuotedMediaTarget({
    jid: 'c@s.whatsapp.net',
    quotedMessage: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg' } } } },
    quotedId: 'OLD_ID'
  });
  let called = false;
  const r1 = await downloadTargetMedia({
    target: expired,
    download: async () => {
      called = true;
      return Buffer.from([1]);
    }
  });
  assert.equal(r1.error, 'expired');
  assert.equal(r1.buffer, null);
  assert.equal(called, false);

  const target = buildQuotedMediaTarget({
    jid: 'c@s.whatsapp.net',
    quotedMessage: { viewOnceMessageV2: { message: IMG } },
    quotedId: 'ORIG_ID'
  });
  const r2 = await downloadTargetMedia({
    target,
    download: async () => {
      throw new Error('gone');
    },
    updateMedia: async () => {
      throw new Error('no_retry');
    }
  });
  assert.equal(r2.error, 'expired');
  assert.equal(r2.buffer, null);
  assert.ok(mediaDownloadErrorText(r2).includes('انتهت صلاحيتها'));
  assert.ok(mediaDownloadErrorText(r2).includes('بسرعة'));
});

test('downloadTargetMedia: الحد الأقصى للحجم (معلن أو فعلي)', async () => {
  const declaredBig = buildQuotedMediaTarget({
    jid: 'c@s.whatsapp.net',
    quotedMessage: { viewOnceMessageV2: { message: { imageMessage: { ...IMG.imageMessage, fileLength: '999999' } } } },
    quotedId: 'big1'
  });
  const r1 = await downloadTargetMedia({
    target: declaredBig,
    download: async () => Buffer.from([1]),
    maxBytes: 1000
  });
  assert.equal(r1.tooBig, true);
  assert.equal(r1.error, 'too_big');

  const actualBig = buildQuotedMediaTarget({
    jid: 'c@s.whatsapp.net',
    quotedMessage: { viewOnceMessageV2: { message: IMG } },
    quotedId: 'big2'
  });
  const r2 = await downloadTargetMedia({
    target: actualBig,
    download: async () => Buffer.alloc(2000),
    maxBytes: 1000
  });
  assert.equal(r2.tooBig, true);
  assert.equal(r2.buffer, null);
});

test('.شوف يعطي رسالة واضحة لو الرسالة سبق فتحها/انتهت صلاحيتها', async () => {
  const reg = buildRegistry();
  const cmd = reg.findById('see');
  const calls = [];
  const ctx = {
    cfg: { prefixes: ['.'], botName: 'دزاي' },
    jid: 'c@s.whatsapp.net',
    sender: 'owner@s.whatsapp.net',
    isOwner: true,
    isGroup: false,
    args: [],
    rest: '',
    quoted: unwrapViewOnce({ viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg' } } } }),
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg' } } } },
    downloadMedia: async () => ({ buffer: null, tooBig: false, error: 'expired' }),
    reply: async (text) => calls.push({ type: 'text', text }),
    sendImage: async () => calls.push({ type: 'image' }),
    sendVideo: async () => calls.push({ type: 'video' }),
    sendAudio: async () => calls.push({ type: 'audio' }),
    sendSticker: async () => calls.push({ type: 'sticker' }),
    panel: async () => calls.push({ type: 'panel' })
  };
  await cmd.run(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'text');
  assert.ok(calls[0].text.includes('انتهت صلاحيتها'));
  assert.ok(calls[0].text.includes('بسرعة'));

  // غلاف عرض مرة واحدة بلا وسائط داخلية (سبق فتحها/فُككت) → رسالة الانتهاء نفسها
  const emptyCalls = [];
  const emptyCtx = {
    ...ctx,
    quoted: {},
    quotedRaw: { viewOnceMessageV2: { message: {} } },
    reply: async (text) => emptyCalls.push({ type: 'text', text })
  };
  await cmd.run(emptyCtx);
  assert.equal(emptyCalls.length, 1);
  assert.equal(emptyCalls[0].type, 'text');
  assert.ok(emptyCalls[0].text.includes('انتهت صلاحيتها'));
});
