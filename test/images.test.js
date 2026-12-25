/**
 * ملف: test/images.test.js
 * اختبارات 1.9.0: فك أغلفة «العرض مرة واحدة»، مخزن الصور المحفوظة،
 *         وأوامر .شوف / .احفظ / .صورة / .صوري / .حذف_صورة وصلاحياتها.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  VIEW_ONCE_TYPES,
  isViewOnceWrapper,
  unwrapViewOnce,
  mediaTypeOf,
  extractViewOnceMedia,
  mediaCaption
} from '../src/lib/viewonce.js';
import { ImageStore, imageKey, MAX_IMAGE_BYTES, MAX_AUTO_IMAGES, imageExtension } from '../src/data/images.js';
import { buildRegistry } from '../src/commands/index.js';
import { canViewSavedImages } from '../src/plugins/images.js';

const IMG_MSG = { imageMessage: { mimetype: 'image/jpeg', caption: 'تعليق الصورة', fileLength: '10' } };
const VID_MSG = { videoMessage: { mimetype: 'video/mp4', caption: '' } };

test('فك غلف «العرض مرة واحدة» الثلاثة والوسائط الداخلية', () => {
  assert.deepEqual([...VIEW_ONCE_TYPES].sort(), ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension'].sort());
  for (const type of VIEW_ONCE_TYPES) {
    const wrapper = { [type]: { message: IMG_MSG } };
    assert.equal(isViewOnceWrapper(wrapper), true);
    assert.equal(mediaTypeOf(wrapper), 'image');
    const inner = unwrapViewOnce(wrapper);
    assert.equal(inner.imageMessage.caption, 'تعليق الصورة');
    const info = extractViewOnceMedia(wrapper);
    assert.equal(info.kind, 'image');
    assert.equal(info.mediaKey, 'imageMessage');
    assert.equal(mediaCaption(wrapper), 'تعليق الصورة');
  }
  // غلاف متداخل
  const nested = { viewOnceMessage: { message: { viewOnceMessageV2: { message: VID_MSG } } } };
  assert.equal(mediaTypeOf(nested), 'video');
  // رسالة عادية ليست غلافًا ولا تُستخرج كعرض مرة واحدة
  assert.equal(isViewOnceWrapper(IMG_MSG), false);
  assert.equal(extractViewOnceMedia(IMG_MSG), null);
  assert.equal(mediaTypeOf({ extendedTextMessage: { text: 'سلام' } }), null);
  assert.equal(unwrapViewOnce(IMG_MSG).imageMessage.caption, 'تعليق الصورة');
});

test('مخزن الصور: حفظ وجلب وقائمة وحذف مع ملفات دائمة على القرص', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dazai-images-'));
  try {
    const store = new ImageStore({ dataDir });
    assert.equal(imageKey('  صورة العائلة '), 'صوره_العايله');
    assert.equal(imageKey('../../etc/passwd'), 'etcpasswd');
    assert.equal(imageExtension('image/png'), 'png');

    const buf = Buffer.from([0xff, 0xd8, 0xff, 0x01, 0x02, 0x03]);
    const saved = store.save('صوره الاختبار', buf, { mimetype: 'image/jpeg', savedBy: 'owner' });
    assert.equal(saved.ok, true);
    const got = store.get('صورة الاختبار');
    assert.ok(got);
    assert.deepEqual(got.buffer, buf);
    assert.equal(got.mimetype, 'image/jpeg');
    assert.equal(store.list().length, 1);
    assert.equal(store.list()[0].name, 'صوره الاختبار');
    // الملف موجود على القرص فعلًا
    assert.ok(fs.existsSync(path.join(dataDir, 'saved-images', 'صوره_الاختبار.jpg')));

    assert.equal(store.remove('صوره الاختبار'), true);
    assert.equal(store.get('صوره الاختبار'), null);
    assert.equal(store.remove('غير موجود'), false);
    assert.equal(store.list().length, 0);

    // رفض الكبير والفارغ
    assert.equal(store.save('كبيرة', Buffer.alloc(MAX_IMAGE_BYTES + 1)).ok, false);
    assert.equal(store.save('فارغة', Buffer.alloc(0)).ok, false);
    assert.equal(store.save('', buf).ok, false);
    store.close();

    // إعادة الفتح تحفظ الفهرس من جديد (البقاء بعد إعادة التشغيل)
    const reopened = new ImageStore({ dataDir });
    reopened.save('دائمة', buf);
    reopened.close();
    const again = new ImageStore({ dataDir });
    assert.ok(again.get('دائمة'));
    again.close();
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('الحفظ التلقائي لعرض مرة واحدة يقتطع الأقدم عند بلوغ الحد', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dazai-images-auto-'));
  try {
    const store = new ImageStore({ dataDir });
    const buf = Buffer.from([1, 2, 3]);
    for (let i = 0; i < MAX_AUTO_IMAGES + 2; i += 1) {
      const res = store.save(`عرض_${i}`, buf, { auto: true, now: 1000 + i });
      assert.equal(res.ok, true);
    }
    const list = store.list();
    assert.equal(list.length, MAX_AUTO_IMAGES);
    assert.ok(!list.some((i) => i.name === 'عرض_0'));
    assert.ok(list.some((i) => i.name === `عرض_${MAX_AUTO_IMAGES + 1}`));
    store.close();
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('أوامر 1.9.0 للصور مسجلة وبالصلاحيات الصحيحة', () => {
  const reg = buildRegistry();
  assert.equal(reg.findByName('شوف').id, 'see');
  assert.equal(reg.findByName('افتح').id, 'see');
  assert.equal(reg.findByName('اظهار').id, 'see');
  assert.equal(reg.findByName('احفظ').id, 'saveImage');
  assert.equal(reg.findByName('صورة').id, 'image');
  assert.equal(reg.findByName('عرض').id, 'image');
  assert.equal(reg.findByName('صوري').id, 'images');
  assert.equal(reg.findByName('حذف صورة').id, 'deleteImage');
  assert.equal(reg.findById('saveImage').ownerOnly, true);
  assert.equal(reg.findById('deleteImage').ownerOnly, true);
  assert.equal(reg.findById('see').category, 'stickers');
  assert.equal(reg.resolveCommandText('شوف').command.id, 'see');
  assert.equal(reg.resolveCommandText('احفظ عائلتي').command.id, 'saveImage');
  assert.equal(reg.resolveCommandText('احفظ عائلتي').rest, 'عائلتي');
});

function makeImageCtx(overrides = {}) {
  const calls = [];
  const ctx = {
    cfg: { prefixes: ['.'], botName: 'دزاي' },
    jid: 'test@s.whatsapp.net',
    sender: 'owner@s.whatsapp.net',
    isOwner: true,
    isGroup: false,
    args: [],
    rest: '',
    quoted: null,
    quotedParticipant: null,
    mentions: [],
    access: { get: () => ({ imagesOwnerOnly: false }) },
    images: null,
    downloadMedia: async () => ({ tooBig: false, buffer: Buffer.from([0xff, 0xd8, 0xff, 0x09]) }),
    sendImage: async (buffer, caption, mimetype) => calls.push({ type: 'image', buffer, caption, mimetype }),
    sendVideo: async (buffer, caption, mimetype) => calls.push({ type: 'video', buffer, caption, mimetype }),
    sendAudio: async (buffer, mimetype) => calls.push({ type: 'audio', buffer, mimetype }),
    sendSticker: async (buffer) => calls.push({ type: 'sticker', buffer }),
    reply: async (text) => calls.push({ type: 'text', text }),
    panel: async (title, lines, opts) => {
      calls.push({ type: 'panel', title, lines, opts });
      return { title, lines };
    },
    ...overrides
  };
  return { ctx, calls };
}

test('.شوف يفتح صورة «عرض مرة واحدة» ويرسلها كصورة عادية', async () => {
  const reg = buildRegistry();
  const cmd = reg.findById('see');
  const { ctx, calls } = makeImageCtx({
    quoted: { imageMessage: { mimetype: 'image/jpeg', caption: 'سر' } }
  });
  await cmd.run(ctx);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'image');
  assert.equal(calls[0].caption, 'سر');
  assert.equal(calls[0].mimetype, 'image/jpeg');
  assert.equal(calls[0].buffer[0], 0xff);

  const vid = makeImageCtx({ quoted: { videoMessage: { mimetype: 'video/mp4' } } });
  await cmd.run(vid.ctx);
  assert.equal(vid.calls[0].type, 'video');

  // بلا رد: رسالة إرشادية
  const none = makeImageCtx();
  await cmd.run(none.ctx);
  assert.equal(none.calls[0].type, 'text');
  assert.ok(none.calls[0].text.includes('.شوف'));

  // رسالة مردود عليها بلا وسائط
  const bad = makeImageCtx({ quoted: { extendedTextMessage: { text: 'كلام' } } });
  await cmd.run(bad.ctx);
  assert.equal(bad.calls[0].type, 'text');
});

test('.احفظ يحفظ الصورة بالاسم ثم .صورة يرسلها و.حذف_صورة يحذفها', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dazai-images-cmd-'));
  try {
    const images = new ImageStore({ dataDir });
    const reg = buildRegistry();
    const save = reg.findById('saveImage');
    const send = reg.findById('image');
    const del = reg.findById('deleteImage');
    const listCmd = reg.findById('images');

    const c1 = makeImageCtx({
      images,
      rest: 'عائلتي',
      quoted: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg' } } } }
    });
    // الملاحظة: في المعالج يُفك الغلاف قبل تمريره للسياق
    c1.ctx.quoted = unwrapViewOnce(c1.ctx.quoted);
    await save.run(c1.ctx);
    assert.equal(c1.calls[0].type, 'panel');
    assert.ok(images.get('عائلتي'));

    const c2 = makeImageCtx({ images, rest: 'عائلتي' });
    await send.run(c2.ctx);
    assert.equal(c2.calls[0].type, 'image');
    assert.equal(c2.calls[0].buffer.length, 4);

    const c3 = makeImageCtx({ images });
    await listCmd.run(c3.ctx);
    assert.ok(c3.calls[0].lines.some((l) => l.includes('عائلتي')));

    const c4 = makeImageCtx({ images, rest: 'عائلتي' });
    await del.run(c4.ctx);
    assert.equal(images.get('عائلتي'), null);
    assert.ok(c4.calls[0].lines[0].includes('حُذفت'));

    // عرض الصور مقصور على المالك عند تفعيل الإعداد
    const c5 = makeImageCtx({
      images,
      rest: 'عائلتي',
      isOwner: false,
      access: { get: () => ({ imagesOwnerOnly: true }) }
    });
    assert.equal(canViewSavedImages(c5.ctx), false);
    await send.run(c5.ctx);
    assert.equal(c5.calls[0].type, 'text');
    assert.ok(c5.calls[0].text.includes('للمالك'));
    images.close();
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
