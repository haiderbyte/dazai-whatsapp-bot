/**
 * ملف: test/viewonce-1104.test.js
 * اختبارات 1.10.4 لنهج كود الإضافة الجاهز لأمر `.شوف`:
 *   - resolveInnerMedia على كل أشكال الاقتباس (viewOnce ? quoted : mediaMessage.imageMessage …).
 *   - downloadInnerContent: downloadContentFromMessage(inner, type.split('/')[0]) وتجميع البايتات.
 *   - ViewOnceVault: المحتوى الداخلي أولًا قبل downloadMediaMessage.
 *   - احتياط إعادة التوجيه forward عند فشل التنزيل.
 *   - سجل مفاتيح الرسالة للتشخيص (طول mediaKey، mimetype، fileEncSha256، directPath).
 *   - تشخيص المالك الكامل عند الفشل.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveInnerMedia,
  describeMediaKeys,
  isMediaContent,
  kindFromMimetype
} from '../src/lib/viewonce.js';
import { downloadInnerContent, collectStreamToBuffer, shortStack } from '../src/lib/media-download.js';
import { ViewOnceVault } from '../src/lib/viewonce-runtime.js';
import { imageCommands, buildViewOnceDiagnostics } from '../src/plugins/images.js';

const MEDIA = {
  mimetype: 'image/jpeg',
  caption: 'من العرض',
  viewOnce: true,
  url: 'https://mmg.whatsapp.net/abc',
  directPath: '/v/t62/abc',
  mediaKey: Buffer.alloc(32, 7),
  fileEncSha256: Buffer.alloc(32, 2),
  fileSha256: Buffer.alloc(32, 3),
  fileLength: '1200'
};

async function* chunks(...parts) {
  for (const p of parts) yield p;
}

test('resolveInnerMedia يفك غلاف viewOnceMessageV2 وV2Extension إلى المحتوى الداخلي', () => {
  const wrapped = { viewOnceMessageV2: { message: { imageMessage: MEDIA } } };
  const info = resolveInnerMedia(wrapped);
  assert.ok(info);
  assert.equal(info.kind, 'image');
  assert.equal(info.mediaKey, 'imageMessage');
  assert.equal(info.type, 'image');
  assert.equal(info.mimetype, 'image/jpeg');
  assert.equal(info.caption, 'من العرض');
  assert.equal(info.viewOnce, true);

  const ext = { viewOnceMessageV2Extension: { message: { videoMessage: { ...MEDIA, mimetype: 'video/mp4' } } } };
  const vinfo = resolveInnerMedia(ext);
  assert.equal(vinfo.kind, 'video');
  assert.equal(vinfo.type, 'video');
  assert.equal(vinfo.mediaKey, 'videoMessage');

  const audio = { viewOnceMessageV2Extension: { message: { audioMessage: { ...MEDIA, mimetype: 'audio/ogg; codecs=opus', ptt: true } } } };
  const ainfo = resolveInnerMedia(audio);
  assert.equal(ainfo.kind, 'audio');
  assert.equal(ainfo.type, 'audio');
});

test('resolveInnerMedia يقبل شكل quoted.mediaMessage وشكل quoted.viewOnce ? quoted المباشر', () => {
  const mediaMessageShape = { viewOnce: false, mediaMessage: { videoMessage: { ...MEDIA, mimetype: 'video/mp4' } } };
  const info = resolveInnerMedia(mediaMessageShape);
  assert.equal(info.kind, 'video');
  assert.equal(info.media.mimetype, 'video/mp4');

  // quoted.viewOnce ? quoted — الكائن نفسه محتوى الوسائط (فيه mimetype وmediaKey)
  const direct = { viewOnce: true, ...MEDIA };
  const d = resolveInnerMedia(direct);
  assert.ok(d);
  assert.equal(d.kind, 'image');
  assert.equal(d.type, 'image');
  assert.equal(d.mediaKey, 'imageMessage');

  const plain = { imageMessage: MEDIA };
  assert.equal(resolveInnerMedia(plain).kind, 'image');
  assert.equal(resolveInnerMedia(null), null);
  assert.equal(resolveInnerMedia({ conversation: 'مرحبا' }), null);
  assert.equal(isMediaContent(MEDIA), true);
  assert.equal(isMediaContent({ conversation: 'x' }), false);
  assert.equal(kindFromMimetype('audio/ogg; codecs=opus'), 'audio');
});

test('describeMediaKeys يسجّل طول mediaKey ونوعه وmimetype وfileEncSha256 وdirectPath', () => {
  const keys = describeMediaKeys({
    viewOnceMessageV2: { message: { imageMessage: { ...MEDIA, mediaKey: Buffer.alloc(0) } } }
  });
  assert.deepEqual(keys.outerKeys, ['viewOnceMessageV2']);
  assert.equal(keys.messageType, 'imageMessage');
  assert.equal(keys.kind, 'image');
  assert.equal(keys.mimetype, 'image/jpeg');
  assert.equal(keys.hasMediaKey, false);
  assert.equal(keys.mediaKeyLength, 0);
  assert.equal(keys.hasUrl, true);
  assert.equal(keys.urlHost, 'mmg.whatsapp.net');
  assert.equal(keys.hasDirectPath, true);
  assert.equal(keys.directPathLength, '/v/t62/abc'.length);
  assert.equal(keys.hasFileEncSha256, true);
  assert.equal(keys.fileEncSha256Length, 32);
  assert.equal(keys.viewOnce, true);
  assert.ok(keys.keysPresent.includes('mimetype'));

  const full = describeMediaKeys({ imageMessage: MEDIA });
  assert.equal(full.hasMediaKey, true);
  assert.equal(full.mediaKeyLength, 32);
});

test('downloadInnerContent يستدعي downloadContent(inner, type) ويجمع البث في Buffer', async () => {
  const calls = [];
  const res = await downloadInnerContent({
    inner: MEDIA,
    type: MEDIA.mimetype.split('/')[0],
    downloadContent: async (media, type) => {
      calls.push({ media, type });
      return chunks(Buffer.from([1, 2]), Buffer.from([3]));
    }
  });
  assert.equal(res.error, null);
  assert.equal(res.source, 'content');
  assert.deepEqual(res.buffer, Buffer.from([1, 2, 3]));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'image');
  assert.equal(calls[0].media, MEDIA);
});

test('downloadInnerContent يرجع content_failed مع تفاصيل الخطأ وtoo_big عند تجاوز الحد', async () => {
  const failed = await downloadInnerContent({
    inner: MEDIA,
    type: 'image',
    downloadContent: async () => {
      throw new Error('Cannot derive from empty media key');
    }
  });
  assert.equal(failed.error, 'failed');
  assert.equal(failed.reason, 'content_failed');
  assert.ok(failed.details.some((d) => d.includes('empty media key')));

  const big = await downloadInnerContent({
    inner: MEDIA,
    type: 'image',
    maxBytes: 2,
    downloadContent: async () => chunks(Buffer.from([1, 2, 3]))
  });
  assert.equal(big.tooBig, true);
  assert.equal(big.error, 'too_big');

  const collected = await collectStreamToBuffer(chunks(Buffer.from('ab'), Buffer.from('cd')), { maxBytes: 10 });
  assert.equal(collected.buffer.toString(), 'abcd');
});

test('ViewOnceVault ينزّل المحتوى الداخلي أولًا عبر downloadContentFromMessage', async () => {
  const calls = [];
  const vault = new ViewOnceVault({
    sock: { user: { id: 'bot@s.whatsapp.net' } },
    cfg: { limits: { maxMediaBytes: 100000 } },
    downloadContent: async (media, type) => {
      calls.push({ type, hasKey: Boolean(media?.mediaKey?.length) });
      return chunks(Buffer.from([9, 9, 9]));
    },
    downloadMedia: async () => {
      throw new Error('downloadMediaMessage should not be needed');
    }
  });
  const res = await vault.downloadForReply({
    jid: 'c@s.whatsapp.net',
    quotedId: 'Q1',
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: MEDIA } } }
  });
  assert.equal(res.error, null);
  assert.equal(res.source, 'content');
  assert.deepEqual(res.buffer, Buffer.from([9, 9, 9]));
  assert.equal(res.kind, 'image');
  assert.equal(res.mimetype, 'image/jpeg');
  assert.equal(res.caption, 'من العرض');
  assert.deepEqual(calls, [{ type: 'image', hasKey: true }]);
});

test('ViewOnceVault.forwardForReply يعيد توجيه الرسالة كوسائط عادية بلا حقل viewOnce', async () => {
  const sends = [];
  const sock = {
    user: { id: 'bot@s.whatsapp.net' },
    sendMessage: async (jid, content, opts) => {
      sends.push({ jid, content, opts });
      return { key: { id: 'FWD1' } };
    }
  };
  const vault = new ViewOnceVault({ sock });
  const res = await vault.forwardForReply({
    jid: 'c@s.whatsapp.net',
    quotedId: 'Q2',
    quotedParticipant: '967711111111@s.whatsapp.net',
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: MEDIA } } }
  });
  assert.equal(res.ok, true);
  assert.equal(sends.length, 1);
  const { content, jid } = sends[0];
  assert.equal(jid, 'c@s.whatsapp.net');
  assert.equal(content.force, true);
  assert.equal(content.forward.key.id, 'Q2');
  assert.equal(content.forward.key.remoteJid, 'c@s.whatsapp.net');
  assert.equal(content.forward.key.participant, '967711111111@s.whatsapp.net');
  assert.equal(content.forward.message.imageMessage.mimetype, 'image/jpeg');
  assert.equal('viewOnce' in content.forward.message.imageMessage, false);
  assert.ok(content.forward.message.imageMessage.mediaKey.length === 32);
});

test('.شوف يرسل الصورة بلا اقتباس (quoted: null) بعد نجاح تنزيل المحتوى الداخلي', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  const calls = [];
  const ctx = {
    jid: 'c@s.whatsapp.net',
    sender: 'owner@s.whatsapp.net',
    isOwner: true,
    quoted: { imageMessage: MEDIA },
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: MEDIA } } },
    quotedId: 'SEE1',
    args: [],
    rest: '',
    reply: async (text) => calls.push({ type: 'text', text }),
    sendImage: async (buffer, caption, mimetype, opts) => calls.push({ type: 'image', buffer, caption, mimetype, opts }),
    sendVideo: async (buffer, caption, mimetype, opts) => calls.push({ type: 'video', buffer, caption, mimetype, opts }),
    sendAudio: async (buffer, mimetype, opts) => calls.push({ type: 'audio', buffer, mimetype, opts }),
    runtime: {
      viewOnceVault: {
        getCaptured: () => null,
        downloadForReply: async () => ({
          buffer: Buffer.from([5, 5]),
          kind: 'image',
          mimetype: 'image/jpeg',
          caption: 'من العرض',
          source: 'content'
        })
      }
    }
  };
  await cmd.run(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'image');
  assert.equal(calls[0].mimetype, 'image/jpeg');
  assert.equal(calls[0].caption, 'من العرض');
  assert.deepEqual(calls[0].opts, { quoted: null });
});

test('1.10.6: .شوف يرد بالنص عند فشل التنزيل ولا يستخدم forward الصامت', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  const calls = [];
  let forwarded = 0;
  const ctx = {
    jid: 'c@s.whatsapp.net',
    sender: 'owner@s.whatsapp.net',
    isOwner: true,
    quoted: { imageMessage: { ...MEDIA, mediaKey: Buffer.alloc(0) } },
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: { ...MEDIA, mediaKey: Buffer.alloc(0) } } } },
    quotedId: 'SEE2',
    args: [],
    rest: '',
    reply: async (text) => calls.push({ type: 'text', text }),
    sendImage: async () => calls.push({ type: 'image' }),
    sendVideo: async () => calls.push({ type: 'video' }),
    sendAudio: async () => calls.push({ type: 'audio' }),
    runtime: {
      viewOnceVault: {
        getCaptured: () => null,
        downloadForReply: async () => ({
          buffer: null,
          tooBig: false,
          error: 'expired',
          reason: 'content_failed',
          details: ['content: empty media key']
        }),
        forwardForReply: async () => {
          forwarded += 1;
          return { ok: true, message: { key: { id: 'FWD' } } };
        }
      }
    }
  };
  await cmd.run(ctx);
  assert.equal(forwarded, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'text');
  assert.ok(calls[0].text.includes('تشخيص للمالك'));
});

test('buildViewOnceDiagnostics يعرض error وreason وdetails ومفاتيح الرسالة للمالك', () => {
  const text = buildViewOnceDiagnostics(
    {
      quotedRaw: {
        viewOnceMessageV2: {
          message: {
            imageMessage: {
              mimetype: 'image/jpeg',
              mediaKey: Buffer.alloc(0),
              directPath: '/v/t62/abc',
              fileEncSha256: Buffer.alloc(32)
            }
          }
        }
      }
    },
    { error: 'expired', reason: 'content_failed', details: ['content: Error: Cannot derive from empty media key | stack: ...'] },
    { forwardError: 'forward failed' }
  );
  assert.ok(text.includes('تشخيص للمالك'));
  assert.ok(text.includes('reason: content_failed'));
  assert.ok(text.includes('details: content: Error: Cannot derive from empty media key'));
  assert.ok(text.includes('forward: forward failed'));
  assert.ok(text.includes('mediaKey=لا'));
  assert.ok(text.includes('type=imageMessage'));
  assert.ok(text.includes('mimetype=image/jpeg'));
  assert.ok(text.includes('fileEncSha256=نعم (32)'));
  assert.ok(text.includes('directPath=نعم (10)'));
});

test('.شوف يرسل التشخيص الكامل للمالك عند فشل التنزيل واحتياط forward', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  const calls = [];
  const ctx = {
    jid: 'c@s.whatsapp.net',
    sender: 'owner@s.whatsapp.net',
    isOwner: true,
    quoted: { imageMessage: { ...MEDIA, mediaKey: Buffer.alloc(0) } },
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: { ...MEDIA, mediaKey: Buffer.alloc(0) } } } },
    quotedId: 'SEE3',
    args: [],
    rest: '',
    reply: async (text) => calls.push(text),
    sendImage: async () => {},
    sendVideo: async () => {},
    sendAudio: async () => {},
    runtime: {
      viewOnceVault: {
        getCaptured: () => null,
        downloadForReply: async () => ({
          buffer: null,
          tooBig: false,
          error: 'expired',
          reason: 'content_failed',
          details: ['content: Error: Cannot derive from empty media key | stack: boom at x (y.js:1:1)']
        }),
        forwardForReply: async () => ({ ok: false, error: 'boom forward' })
      }
    }
  };
  await cmd.run(ctx);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes('تشخيص للمالك'));
  assert.ok(calls[0].includes('reason: content_failed'));
  assert.ok(calls[0].includes('mediaKey=لا'));
  assert.ok(calls[0].includes('type=imageMessage'));
});

test('.شوف لا يعرض التشخيص لغير المالك', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  const calls = [];
  const ctx = {
    jid: 'c@s.whatsapp.net',
    sender: 'user@s.whatsapp.net',
    isOwner: false,
    quoted: { imageMessage: { ...MEDIA, mediaKey: Buffer.alloc(0) } },
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: { ...MEDIA, mediaKey: Buffer.alloc(0) } } } },
    quotedId: 'SEE4',
    args: [],
    rest: '',
    reply: async (text) => calls.push(text),
    sendImage: async () => {},
    sendVideo: async () => {},
    sendAudio: async () => {},
    runtime: {
      viewOnceVault: {
        getCaptured: () => null,
        downloadForReply: async () => ({ buffer: null, tooBig: false, error: 'expired', reason: 'content_failed', details: [] }),
        forwardForReply: async () => ({ ok: false, error: 'boom' })
      }
    }
  };
  await cmd.run(ctx);
  assert.equal(calls.length, 1);
  assert.ok(!calls[0].includes('تشخيص للمالك'));
  assert.ok(calls[0].includes('انتهت صلاحيتها'));
});

test('shortStack يعيد أول أسطر من stack الخطأ', () => {
  const err = new Error('boom');
  err.stack = 'Error: boom\n    at a (a.js:1:1)\n    at b (b.js:2:2)\n    at c\n    at d';
  const out = shortStack(err);
  assert.ok(out.startsWith('Error: boom |'));
  assert.ok(out.includes('a.js:1:1'));
  assert.ok(!out.includes('at d'));
});
