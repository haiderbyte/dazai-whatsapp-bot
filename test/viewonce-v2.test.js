/**
 * ملف: test/viewonce-v2.test.js
 * اختبارات 1.10.3: إصلاح `.شوف` على «عرض مرة واحدة» حقيقي:
 *   - فك الأغلفة الثلاثة وأشكال الاقتباس من مستودعات بوتات Baileys (GataBot).
 *   - كشف مفتاح mediaKey الفارغ/الناقص في الاقتباس (تحديث واتساب).
 *   - التنزيل المباشر عبر downloadContentFromMessage كما في GataBot-MD.
 *   - إعادة الرفع عبر updateMediaMessage، والرد على رسالة البوت نفسه (fromMe).
 *   - المخزن المؤقت لوسائط العرض مرة واحدة الملتقطة لحظة الوصول.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VIEW_ONCE_TYPES,
  unwrapViewOnce,
  isViewOnceWrapper,
  extractViewOnceMedia,
  mediaTypeOf,
  buildQuotedMediaTarget,
  chooseQuotedMediaMessage,
  mediaLooksExpired,
  mediaProblem,
  describeTarget,
  downloadTypeOf,
  ViewOnceCache
} from '../src/lib/viewonce.js';
import { downloadTargetMedia, errorInfo } from '../src/lib/media-download.js';

const FULL_IMAGE = {
  imageMessage: {
    mimetype: 'image/jpeg',
    caption: 'سر',
    viewOnce: true,
    url: 'https://mmg.whatsapp.net/abc',
    directPath: '/v/t62/abc',
    mediaKey: Buffer.from('KEY123'),
    fileLength: '1200'
  }
};

test('أشكال GataBot: viewOnceMessageV2 وV2Extension وviewOnceMessage تُفك وتُستخرج', () => {
  for (const type of VIEW_ONCE_TYPES) {
    const gata = { [type]: { message: FULL_IMAGE } };
    // GataBot يقرأ m.message.viewOnceMessageV2.message ثم Object.keys(msg)[0]
    assert.equal(isViewOnceWrapper(gata), true);
    const info = extractViewOnceMedia(gata);
    assert.ok(info);
    assert.equal(info.kind, 'image');
    assert.equal(info.mediaKey, 'imageMessage');
    assert.equal(Object.keys(unwrapViewOnce(gata))[0], 'imageMessage');
    assert.equal(mediaTypeOf(gata), 'image');
  }

  // V2Extension يحمل أحيانًا صوتًا أو ptv (فيديو دائري) كما في Baileys
  const audio = { viewOnceMessageV2Extension: { message: { audioMessage: { mimetype: 'audio/ogg', ptt: true, url: 'u', mediaKey: Buffer.from('k') } } } };
  assert.equal(mediaTypeOf(audio), 'audio');
  const ptv = { viewOnceMessageV2Extension: { message: { ptvMessage: { mimetype: 'video/mp4', url: 'u', mediaKey: Buffer.from('k') } } } };
  assert.equal(mediaTypeOf(ptv), 'video');
  assert.equal(downloadTypeOf('ptvMessage'), 'video');
  // غلاف ephemeral حول view-once (نمط LoliBot: m.message?.ephemeralMessage?.message || ...)
  const wrapped = { ephemeralMessage: { message: { viewOnceMessageV2: { message: FULL_IMAGE } } } };
  assert.equal(mediaTypeOf(wrapped), 'image');
  assert.equal(extractViewOnceMedia(wrapped)?.media?.caption, 'سر');
});

test('اقتباس «عرض مرة واحدة» بمفتاح mediaKey فارغ (تحديث واتساب) يُكشف بوضوح', () => {
  const quotedMessage = {
    viewOnceMessageV2: {
      message: {
        imageMessage: {
          mimetype: 'image/jpeg',
          url: 'https://mmg.whatsapp.net/abc',
          directPath: '/v/t62/abc',
          mediaKey: Buffer.alloc(0)
        }
      }
    }
  };
  const target = buildQuotedMediaTarget({ jid: 'c@s.whatsapp.net', quotedMessage, quotedId: 'M1' });
  assert.ok(target);
  assert.equal(mediaProblem(target), 'empty_media_key');
  assert.equal(mediaLooksExpired(target), true);
  const info = describeTarget(target);
  assert.equal(info.emptyMediaKey, true);
  assert.equal(info.hasMediaKey, false);
  // بلا مفتاح صالح لا نحاول تنزيل شيء
  let called = false;
  return downloadTargetMedia({
    target,
    download: async () => {
      called = true;
      return Buffer.from([1]);
    }
  }).then((res) => {
    assert.equal(called, false);
    assert.equal(res.error, 'expired');
    assert.equal(res.reason, 'empty_media_key');
    assert.ok(res.details.some((d) => d.includes('empty_media_key')));
  });
});

test('chooseQuotedMediaMessage يختار الأصل الكامل بدل اقتباس ناقص المفتاح', () => {
  const incompleteQuote = {
    viewOnceMessageV2: {
      message: { imageMessage: { mimetype: 'image/jpeg', viewOnce: true, mediaKey: Buffer.alloc(0) } }
    }
  };
  const original = { viewOnceMessageV2: { message: FULL_IMAGE } };
  const chosen = chooseQuotedMediaMessage(incompleteQuote, original);
  assert.equal(chosen, original);
  const target = buildQuotedMediaTarget({
    jid: 'c@s.whatsapp.net',
    quotedMessage: chosen,
    quotedId: 'M2'
  });
  assert.equal(mediaProblem(target), null);
  // الاقتباس الكامل يُستخدم كما هو
  assert.equal(chooseQuotedMediaMessage(original, original), original);
});

test('downloadTargetMedia: تنزيل مباشر من محتوى الوسائط (أسلوب GataBot) لما يفشل downloadMediaMessage', async () => {
  const target = buildQuotedMediaTarget({
    jid: 'c@s.whatsapp.net',
    quotedMessage: { viewOnceMessageV2: { message: FULL_IMAGE } },
    quotedId: 'M3'
  });
  const calls = [];
  let updateCalled = false;
  const res = await downloadTargetMedia({
    target,
    download: async () => {
      calls.push('download');
      const err = new Error('Failed to fetch stream');
      err.output = { statusCode: 404 };
      throw err;
    },
    downloadContent: async ({ media, mediaKey, kind }) => {
      calls.push(`content:${mediaKey}:${kind}`);
      assert.ok(media.url);
      return Buffer.from([4, 5, 6]);
    },
    updateMedia: async () => {
      updateCalled = true;
      return null;
    },
    maxBytes: 10000
  });
  assert.equal(res.error, null);
  assert.deepEqual(res.buffer, Buffer.from([4, 5, 6]));
  assert.equal(res.source, 'direct');
  assert.equal(updateCalled, false);
  assert.deepEqual(calls, ['download', 'content:imageMessage:image']);
  assert.ok(res.details.some((d) => d.includes('status 404')));
});

test('downloadTargetMedia: فشل التنزيلين ثم updateMediaMessage ثم نجاح التنزيل المباشر', async () => {
  const media = { ...FULL_IMAGE.imageMessage, url: 'https://mmg.whatsapp.net/old' };
  const quotedMessage = { viewOnceMessageV2: { message: { imageMessage: media } } };
  const target = buildQuotedMediaTarget({
    jid: 'c@s.whatsapp.net',
    quotedMessage,
    quotedId: 'M4',
    quotedParticipant: 'sender@s.whatsapp.net',
    fromMe: false
  });
  let contentCalls = 0;
  const updateInputs = [];
  const res = await downloadTargetMedia({
    target,
    download: async () => {
      throw new Error('gone');
    },
    downloadContent: async ({ media: m }) => {
      contentCalls += 1;
      if (contentCalls === 1) throw new Error('still gone');
      assert.equal(m.url, 'https://mmg.whatsapp.net/fresh');
      return Buffer.from([9, 8, 7]);
    },
    updateMedia: async (waMessage) => {
      updateInputs.push(waMessage);
      // مثل sock.updateMediaMessage: يعدّل بيانات الوسائط في مكانها
      waMessage.message.imageMessage.url = 'https://mmg.whatsapp.net/fresh';
      waMessage.message.imageMessage.directPath = '/v/t62/fresh';
      return waMessage;
    },
    maxBytes: 10000
  });
  assert.equal(res.error, null);
  assert.deepEqual(res.buffer, Buffer.from([9, 8, 7]));
  assert.equal(res.source, 'direct-after-update');
  assert.equal(updateInputs.length, 1);
  assert.equal(updateInputs[0].key.id, 'M4');
  assert.equal(updateInputs[0].key.participant, 'sender@s.whatsapp.net');
  assert.equal(updateInputs[0].message.viewOnceMessageV2, undefined);
  assert.equal(updateInputs[0].message.imageMessage.caption, 'سر');
});

test('بناء هدف الرد على رسالة البوت نفسه (view once copy): fromMe وبلا participant', () => {
  const own = buildQuotedMediaTarget({
    jid: 'group@g.us',
    quotedMessage: { viewOnceMessageV2Extension: { message: FULL_IMAGE } },
    quotedId: 'OWN_MSG',
    quotedParticipant: '967778668253@s.whatsapp.net',
    fromMe: true
  });
  assert.ok(own);
  assert.equal(own.key.fromMe, true);
  assert.equal('participant' in own.key, false);
  assert.equal(own.viewOnce, true);
  const other = buildQuotedMediaTarget({
    jid: 'group@g.us',
    quotedMessage: { viewOnceMessageV2: { message: FULL_IMAGE } },
    quotedId: 'OTHER_MSG',
    quotedParticipant: '967711111111@s.whatsapp.net',
    fromMe: false
  });
  assert.equal(other.key.fromMe, false);
  assert.equal(other.key.participant, '967711111111@s.whatsapp.net');
});

test('downloadTargetMedia: mediaKey مفقود تمامًا ورسالة عادية ترد failed بسببها', async () => {
  const target = buildQuotedMediaTarget({
    jid: 'c@s.whatsapp.net',
    quotedMessage: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg', url: 'u' } } } },
    quotedId: 'M5'
  });
  const res = await downloadTargetMedia({ target, download: async () => Buffer.from([1]) });
  assert.equal(res.error, 'expired');
  assert.equal(res.reason, 'missing_media_key');
  const plain = { ...target, viewOnce: false };
  const res2 = await downloadTargetMedia({ target: plain, download: async () => Buffer.from([1]) });
  assert.equal(res2.error, 'failed');
  assert.equal(res2.reason, 'missing_media_key');
});

test('downloadTargetMedia: طلب إعادة الرفع يفشل ← reason=retry_failed مع تفاصيل', async () => {
  const target = buildQuotedMediaTarget({
    jid: 'c@s.whatsapp.net',
    quotedMessage: { viewOnceMessageV2: { message: FULL_IMAGE } },
    quotedId: 'M6'
  });
  const res = await downloadTargetMedia({
    target,
    download: async () => {
      throw new Error('gone');
    },
    updateMedia: async () => {
      const err = new Error('Media re-upload failed by device (ERROR)');
      err.output = { statusCode: 404 };
      throw err;
    }
  });
  assert.equal(res.error, 'expired');
  assert.equal(res.reason, 'retry_failed');
  assert.ok(res.details.some((d) => d.includes('updateMedia')));
  assert.ok(res.details.some((d) => d.includes('status 404')));
});

test('errorInfo يستخرج رمز الحالة من Boom (output.statusCode) ومن status', () => {
  const boom = new Error('Failed');
  boom.output = { statusCode: 410 };
  assert.equal(errorInfo(boom).status, 410);
  assert.equal(errorInfo({ message: 'x', status: 404 }).status, 404);
  assert.equal(errorInfo(null), null);
});

test('ViewOnceCache: يحتفظ بالأحدث ويحذف الأقدم وينتهي بعد المدة', async () => {
  let now = 1000;
  const cache = new ViewOnceCache({ maxEntries: 2, maxTotalBytes: 100, ttlMs: 50, now: () => now });
  cache.set('a', { buffer: Buffer.from([1, 2, 3]), kind: 'image', mimetype: 'image/jpeg', caption: 'أ' });
  cache.set('b', { buffer: Buffer.from([4, 5]), kind: 'video', mimetype: 'video/mp4' });
  assert.equal(cache.get('a').caption, 'أ');
  cache.set('c', { buffer: Buffer.from([6]), kind: 'image' });
  assert.equal(cache.size, 2);
  assert.equal(cache.get('b'), null);
  assert.ok(cache.get('a'));
  assert.ok(cache.get('c'));
  now += 60;
  assert.equal(cache.get('a'), null);
  assert.equal(cache.size, 0);
});
