/**
 * ملف: test/viewonce-1106.test.js
 * اختبارات 1.10.6 لضمان رد `.شوف` دائمًا وعدم تعليقه:
 *   - الفشل يرد بالنص (وتشخيص المالك) ولا يوجد مسار صامت.
 *   - استثناء داخل التنزيل أو داخل الأمر يرد برسالة بدل السكوت.
 *   - قراءة بث التنزيل محدودة بمهلة (لا تعلّق للأبد).
 *   - viewOnceReplyBudgetMs تحدّ من زمن downloadForReply كله.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { collectStreamToBuffer, downloadInnerContent } from '../src/lib/media-download.js';
import { ViewOnceVault } from '../src/lib/viewonce-runtime.js';
import { imageCommands, thrownDiagnostics } from '../src/plugins/images.js';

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

function makeCtx({ isOwner = true, vault = {} } = {}) {
  const calls = [];
  const ctx = {
    jid: 'c@s.whatsapp.net',
    sender: isOwner ? 'owner@s.whatsapp.net' : 'user@s.whatsapp.net',
    isOwner,
    logger: { error() {}, warn() {}, debug() {} },
    quoted: { imageMessage: MEDIA },
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: MEDIA } } },
    quotedId: 'VO1106',
    args: [],
    rest: '',
    reply: async (text) => calls.push({ type: 'text', text: String(text) }),
    sendImage: async (...a) => calls.push({ type: 'image', args: a }),
    sendVideo: async (...a) => calls.push({ type: 'video', args: a }),
    sendAudio: async (...a) => calls.push({ type: 'audio', args: a }),
    runtime: {
      viewOnceVault: {
        getCaptured: () => null,
        downloadForReply: async () => ({ buffer: null, tooBig: false, error: 'failed', reason: 'content_failed', details: ['content: boom'] }),
        forwardForReply: async () => ({ ok: true }),
        ...vault
      }
    }
  };
  return { ctx, calls };
}

test('1.10.6: .شوف ما يسكت — يرد بالنص حتى لو forwardForReply يرجّع ok', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  let forwarded = 0;
  const { ctx, calls } = makeCtx({
    vault: {
      forwardForReply: async () => {
        forwarded += 1;
        return { ok: true };
      }
    }
  });
  await cmd.run(ctx);
  assert.equal(forwarded, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'text');
  assert.ok(calls[0].text.includes('تشخيص للمالك'));
  assert.ok(calls[0].text.includes('reason: content_failed'));
});

test('1.10.6: .شوف يرد بالنص لو downloadForReply رمى استثناء', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  const { ctx, calls } = makeCtx({
    vault: {
      downloadForReply: async () => {
        throw new Error('boom inside vault');
      }
    }
  });
  await cmd.run(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'text');
  assert.ok(calls[0].text.includes('انتهت صلاحيتها') || calls[0].text.includes('تعذّر'));
  assert.ok(calls[0].text.includes('boom inside vault'));
  assert.ok(calls[0].text.includes('تشخيص للمالك'));
});

test('1.10.6: .شوف يرد برسالة قصيرة لغير المالك عند الفشل', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  const { ctx, calls } = makeCtx({ isOwner: false });
  await cmd.run(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'text');
  assert.ok(!calls[0].text.includes('تشخيص للمالك'));
});

test('1.10.6: .شوف يرد لو صار استثناء غير متوقع داخل الأمر نفسه', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  const { ctx, calls } = makeCtx();
  ctx.quoted = {
    imageMessage: MEDIA,
    get someThing() {
      throw new Error('unexpected getter boom');
    }
  };
  // mediaTypeOf لا يلمس الحقول الغريبة؛ نكسر getCaptured بدلًا من ذلك
  ctx.runtime.viewOnceVault.getCaptured = () => {
    throw new Error('captured boom');
  };
  await cmd.run(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'text');
  assert.ok(calls[0].text.includes('captured boom'));
  assert.ok(calls[0].text.includes('تشخيص للمالك'));
});

test('thrownDiagnostics يحوي الاسم والرسالة ومقتطف stack', () => {
  const err = new Error('kaput');
  err.stack = 'Error: kaput\n    at a (a.js:1:1)\n    at b (b.js:2:2)';
  const text = thrownDiagnostics(err);
  assert.ok(text.includes('error: exception'));
  assert.ok(text.includes('Error: kaput'));
  assert.ok(text.includes('stack:'));
  assert.ok(text.includes('a.js:1:1'));
});

test('1.10.6: collectStreamToBuffer يتوقف بمهلة لو البث لا ينتهي', async () => {
  const stuck = new Readable({ read() {} });
  const startedAt = Date.now();
  await assert.rejects(() => collectStreamToBuffer(stuck, { timeoutMs: 40 }), /content_stream_timeout/);
  assert.ok(Date.now() - startedAt < 1500);
});

test('1.10.6: downloadInnerContent يرجع content_failed بمهلة لو البث لا ينتهي', async () => {
  const stuck = new Readable({ read() {} });
  const res = await downloadInnerContent({
    inner: MEDIA,
    type: 'image',
    timeoutMs: 50,
    streamTimeoutMs: 50,
    downloadContent: async () => stuck
  });
  assert.equal(res.buffer, null);
  assert.equal(res.reason, 'content_failed');
  assert.ok(res.details.some((d) => d.includes('content_stream_timeout') || d.includes('timeout')));
});

test('1.10.6: downloadForReply لا يعلّق — يرجع فشل ضمن الميزانية الزمنية', async () => {
  const vault = new ViewOnceVault({
    cfg: { limits: { viewOnceReplyBudgetMs: 250, maxMediaBytes: 100000 } },
    downloadContent: () => new Promise(() => {}),
    downloadMedia: () => new Promise(() => {})
  });
  const startedAt = Date.now();
  const res = await vault.downloadForReply({
    jid: 'c@s.whatsapp.net',
    quotedId: 'VO1106B',
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: MEDIA } } }
  });
  assert.equal(res.buffer, null);
  assert.ok(res.reason);
  assert.ok(Date.now() - startedAt < 3000);
});

test('1.10.6: downloadForReply يرجّع نتيجة بدل ما يرمي لو تنزيل المحتوى رمى', async () => {
  const vault = new ViewOnceVault({
    cfg: { limits: { viewOnceReplyBudgetMs: 500, maxMediaBytes: 100000 } },
    downloadContent: () => {
      throw new Error('sync boom');
    },
    downloadMedia: async () => {
      throw new Error('media boom');
    }
  });
  const res = await vault.downloadForReply({
    jid: 'c@s.whatsapp.net',
    quotedId: 'VO1106C',
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: MEDIA } } }
  });
  assert.equal(res.buffer, null);
  assert.equal(res.error, 'expired');
});
