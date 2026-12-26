/**
 * ملف: test/viewonce-captured.test.js
 * اختبارات 1.10.3 لأمر `.شوف` مع النسخة الملتقطة عند وصول «العرض مرة واحدة»
 * ورسائل الخطأ التي توضّح سبب تعذّر التنزيل.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { imageCommands, mediaDownloadErrorText } from '../src/plugins/images.js';

function makeSeeCtx(overrides = {}) {
  const calls = [];
  const ctx = {
    jid: 'c@s.whatsapp.net',
    sender: 'owner@s.whatsapp.net',
    isOwner: true,
    quoted: null,
    quotedRaw: null,
    quotedId: null,
    args: [],
    rest: '',
    reply: async (text) => calls.push({ type: 'text', text }),
    sendImage: async (buffer, caption, mimetype) => calls.push({ type: 'image', buffer, caption, mimetype }),
    sendVideo: async (buffer, caption, mimetype) => calls.push({ type: 'video', buffer, caption, mimetype }),
    sendAudio: async (buffer, mimetype) => calls.push({ type: 'audio', buffer, mimetype }),
    downloadMedia: async () => ({ buffer: null, tooBig: false, error: 'expired', reason: 'empty_media_key' }),
    ...overrides
  };
  return { ctx, calls };
}

test('.شوف يرسل النسخة الملتقطة عند وصول العرض مرة واحدة حتى لو الاقتباس ناقص', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  const { ctx, calls } = makeSeeCtx({
    quoted: {},
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg', mediaKey: Buffer.alloc(0) } } } },
    quotedId: 'CAPTURED_1',
    getCapturedViewOnce: (id) =>
      id === 'CAPTURED_1'
        ? { buffer: Buffer.from([1, 2, 3]), kind: 'image', mimetype: 'image/jpeg', caption: 'من العرض' }
        : null,
    downloadMedia: async () => {
      throw new Error('should not download when captured copy exists');
    }
  });
  await cmd.run(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'image');
  assert.equal(calls[0].caption, 'من العرض');
  assert.equal(calls[0].mimetype, 'image/jpeg');
  assert.deepEqual(calls[0].buffer, Buffer.from([1, 2, 3]));
});

test('.شوف يستخدم نوع الوسائط من النسخة الملتقطة (فيديو) رغم غياب الوسائط في الاقتباس', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  const { ctx, calls } = makeSeeCtx({
    quoted: {},
    quotedRaw: { viewOnceMessageV2Extension: { message: {} } },
    quotedId: 'CAPTURED_VID',
    getCapturedViewOnce: () => ({ buffer: Buffer.from([7, 8]), kind: 'video', mimetype: 'video/mp4', caption: '' })
  });
  await cmd.run(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'video');
  assert.equal(calls[0].mimetype, 'video/mp4');
});

test('.شوف يوضّح سبب الفشل في رسالة الخطأ (مفتاح وسائط فارغ)', async () => {
  const cmd = imageCommands.find((c) => c.id === 'see');
  const { ctx, calls } = makeSeeCtx({
    quoted: { imageMessage: { mimetype: 'image/jpeg' } },
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg' } } } },
    quotedId: 'NO_CAPTURE',
    getCapturedViewOnce: () => null
  });
  await cmd.run(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'text');
  assert.ok(calls[0].text.includes('انتهت صلاحيتها'));
  assert.ok(calls[0].text.includes('مفتاح الوسائط فارغ'));
});

test('mediaDownloadErrorText يعرض وصف السبب لكل حالات الفشل', () => {
  const empty = mediaDownloadErrorText({ error: 'expired', reason: 'empty_media_key' });
  assert.ok(empty.includes('انتهت صلاحيتها'));
  assert.ok(empty.includes('بسرعة'));
  assert.ok(empty.includes('مفتاح الوسائط فارغ'));
  const retry = mediaDownloadErrorText({ error: 'expired', reason: 'retry_failed' });
  assert.ok(retry.includes('إعادة الرفع'));
  assert.equal(mediaDownloadErrorText({ tooBig: true }), 'حجم الملف كبير، ما أقدر أنزّله.');
});
