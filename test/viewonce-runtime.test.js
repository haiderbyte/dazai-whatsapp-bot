/**
 * ملف: test/viewonce-runtime.test.js
 * اختبارات 1.10.3 لخدمة العرض مرة واحدة: اختيار النسخة الأصلية عند اقتباس
 * ناقص، تمييز الرد على رسالة البوت نفسه (fromMe)، واستخدام المخزن الملتقط.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ViewOnceVault } from '../src/lib/viewonce-runtime.js';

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

test('ViewOnceVault يبني هدف الرد من النسخة الأصلية عندما يكون الاقتباس ناقص المفتاح', () => {
  const sock = {
    user: { id: '967778668253:12@s.whatsapp.net', lid: '123456789@lid' }
  };
  const vault = new ViewOnceVault({ sock, cfg: { limits: { maxMediaBytes: 10000 } } });
  const original = { viewOnceMessageV2: { message: FULL_IMAGE } };
  vault.rememberOriginal('c@s.whatsapp.net', 'ORIG_1', original);
  const ctx = {
    jid: 'c@s.whatsapp.net',
    quotedId: 'ORIG_1',
    quotedParticipant: '967711111111@s.whatsapp.net',
    quoted: {},
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg', mediaKey: Buffer.alloc(0) } } } }
  };
  const target = vault.buildReplyTarget(ctx);
  assert.ok(target);
  assert.equal(target.mediaKey, 'imageMessage');
  assert.equal(target.media.mediaKey.length, 6);
  assert.equal(target.key.id, 'ORIG_1');
  assert.equal(target.key.fromMe, false);
  assert.equal(target.key.participant, '967711111111@s.whatsapp.net');
});

test('ViewOnceVault يميّز الرد على رسالة البوت نفسه (LID أو معرّف رسالة أرسلها البوت)', () => {
  const sock = {
    user: { id: '967778668253:12@s.whatsapp.net', lid: '123456789@lid' }
  };
  const vault = new ViewOnceVault({ sock });
  // بالـ LID
  assert.equal(vault.isQuotedFromMe({ quotedParticipant: '123456789@lid' }), true);
  // برقم البوت
  assert.equal(vault.isQuotedFromMe({ quotedParticipant: '967778668253@s.whatsapp.net' }), true);
  // عبر سجل الرسائل المرسلة عندما لا يرسل واتساب participant في الخاص
  const outbound = { isOwnMessage: (id) => id === 'SENT_BY_BOT' };
  assert.equal(vault.isQuotedFromMe({ quotedId: 'SENT_BY_BOT', outbound }), true);
  assert.equal(vault.isQuotedFromMe({ quotedId: 'OTHER', outbound }), false);
  const target = vault.buildReplyTarget({
    jid: 'group@g.us',
    quotedId: 'SENT_BY_BOT',
    quotedParticipant: '967778668253@s.whatsapp.net',
    quotedRaw: { viewOnceMessageV2Extension: { message: FULL_IMAGE } },
    outbound
  });
  assert.ok(target);
  assert.equal(target.key.fromMe, true);
  assert.equal('participant' in target.key, false);
});

test('ViewOnceVault يرجع النسخة الملتقطة المنتهية فورًا دون شبكة', async () => {
  const vault = new ViewOnceVault({ sock: { user: { id: 'bot@s.whatsapp.net' } } });
  vault.cache.set('CAP_1', {
    buffer: Buffer.from([1, 2, 3]),
    kind: 'image',
    mimetype: 'image/jpeg',
    caption: 'ملتقطة'
  });
  const res = await vault.downloadForReply({
    jid: 'c@s.whatsapp.net',
    quotedId: 'CAP_1',
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: { mediaKey: Buffer.alloc(0) } } } }
  });
  assert.equal(res.source, 'captured');
  assert.deepEqual(res.buffer, Buffer.from([1, 2, 3]));
  assert.equal(res.kind, 'image');
  assert.equal(res.caption, 'ملتقطة');
  assert.equal(res.mimetype, 'image/jpeg');
});
