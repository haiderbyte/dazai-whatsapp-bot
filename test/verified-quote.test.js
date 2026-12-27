import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVerifiedQuote, verifiedThumbnail, verifiedQuoteContext, normalizeUserJid, attachVerifiedContext, VERIFIED_VCARD, VERIFIED_NAME } from '../src/lib/verified-quote.js';
import { Outbound } from '../src/lib/outbound.js';
import { buildHidetagMessage } from '../src/plugins/hidetag.js';

test('الاقتباس الموثّق getVerified كما في .بروفايل: حالة status@broadcast وlocationMessage باسم DAZAI VERIFIED ✅ وvCard وصورة مصغرة', () => {
  const q = buildVerifiedQuote(123);
  assert.equal(q.key.id, 'DAZAI_VERIFIED_123');
  assert.equal(q.key.remoteJid, 'status@broadcast');
  assert.equal(q.key.participants, '0@s.whatsapp.net');
  assert.equal(q.key.fromMe, false);
  assert.equal(q.participant, '0@s.whatsapp.net');
  assert.ok(q.message.locationMessage);
  assert.equal(q.message.locationMessage.name, 'DAZAI VERIFIED ✅');
  assert.equal(q.message.locationMessage.name, VERIFIED_NAME);
  assert.ok(q.message.locationMessage.vcard.startsWith('BEGIN:VCARD\nVERSION:3.0\n'));
  assert.ok(q.message.locationMessage.vcard.includes('FN:𝐃𝐀𝐙𝐀𝐈 𝐁𝐎𝐓'));
  assert.ok(q.message.locationMessage.vcard.includes('ORG:DAZAI SYSTEM'));
  assert.ok(q.message.locationMessage.vcard.includes('item1.TEL;waid=19709001746:+1 (970) 900-1746'));
  assert.ok(q.message.locationMessage.vcard.includes('item1.X-ABLabel:DAZAI SUPPORT'));
  assert.ok(q.message.locationMessage.vcard.includes('X-WA-BIZ-DESCRIPTION:Official DAZAI Bot Verified Service'));
  assert.ok(q.message.locationMessage.vcard.includes('X-WA-BIZ-NAME:𝐃𝐀𝐙𝐀𝐈 𝐁𝐎𝐓'));
  assert.ok(q.message.locationMessage.vcard.includes('END:VCARD'));
  assert.equal(q.message.locationMessage.vcard, VERIFIED_VCARD);
  assert.ok(verifiedThumbnail()?.length > 0);
  assert.ok(q.message.locationMessage.jpegThumbnail?.length > 0);
});

test('verifiedQuoteContext يستخدم remoteJid status@broadcast وparticipant 0@s.whatsapp.net ونفس محتوى getVerified', () => {
  const ctx = verifiedQuoteContext(321);
  assert.equal(ctx.participant, '0@s.whatsapp.net');
  assert.equal(ctx.stanzaId, 'DAZAI_VERIFIED_321');
  assert.equal(ctx.remoteJid, 'status@broadcast');
  assert.equal(ctx.quotedMessage.locationMessage.name, 'DAZAI VERIFIED ✅');
  assert.equal(ctx.quotedMessage.locationMessage.vcard, VERIFIED_VCARD);
  assert.equal(normalizeUserJid('967778668253:12@s.whatsapp.net'), '967778668253@s.whatsapp.net');
  assert.equal(normalizeUserJid(''), '');
});

test('attachVerifiedContext يدمج السياق في أي نوع محتوى ويحافظ على externalAdReply ولا يلمس الحذف', () => {
  const ctx = verifiedQuoteContext(10);
  const interactive = attachVerifiedContext({ interactive: { body: 'x', nativeFlow: { buttons: [] } } }, ctx);
  assert.ok(interactive.interactive);
  assert.equal(interactive.contextInfo.stanzaId, 'DAZAI_VERIFIED_10');
  assert.equal(interactive.contextInfo.participant, '0@s.whatsapp.net');
  assert.equal(interactive.contextInfo.remoteJid, 'status@broadcast');
  const withAd = attachVerifiedContext(
    { text: 'مرحبا', contextInfo: { externalAdReply: { title: 'T' } } },
    ctx
  );
  assert.equal(withAd.contextInfo.externalAdReply.title, 'T');
  assert.equal(withAd.contextInfo.quotedMessage.locationMessage.name, 'DAZAI VERIFIED ✅');
  assert.deepEqual(attachVerifiedContext({ delete: { id: '1' } }, ctx), { delete: { id: '1' } });
});

test('Outbound يرفق اقتباس getVerified داخل المحتوى لكل الأنواع (نص/صورة/ملصق/أزرار/قائمة/تفاعلية)', async () => {
  const sent = [];
  const sock = {
    user: { id: '967778668253:7@s.whatsapp.net' },
    sendMessage: async (jid, content, opts) => {
      sent.push({ jid, content, opts });
      return { key: { id: `m${sent.length}` } };
    }
  };
  const out = new Outbound({ sock, logger: null, limits: { minSendIntervalMs: 0, maxMessageLength: 4000 } });
  const jid = 'g@g.us';
  await out.sendText(jid, 'نص', { mentions: ['1@lid'] });
  await out.sendImage(jid, Buffer.from('img'), 'كابشن');
  await out.sendSticker(jid, Buffer.from('webp'));
  await out.sendButtons(jid, { body: 'أزرار', buttons: [{ id: 'a', text: 'زر' }] });
  await out.sendList(jid, { body: 'قائمة', sections: [{ title: 'ق', rows: [{ id: 'r', title: 'صف' }] }] });
  await out.send(jid, { interactive: { body: 'تفاعلية', nativeFlow: { buttons: [{ type: 'quick_reply', id: 'q', text: 'تم' }] } } });

  assert.equal(sent.length, 6);
  for (const item of sent) {
    const ci = item.content.contextInfo;
    assert.ok(ci, 'الاقتباس داخل المحتوى');
    assert.equal(ci.quotedMessage.locationMessage.name, 'DAZAI VERIFIED ✅');
    assert.ok(ci.quotedMessage.locationMessage.vcard.includes('𝐃𝐀𝐙𝐀𝐈 𝐁𝐎𝐓'));
    assert.equal(ci.participant, '0@s.whatsapp.net');
    assert.equal(ci.remoteJid, 'status@broadcast');
    assert.equal(item.opts.quoted.key.remoteJid, 'status@broadcast');
    assert.equal(item.opts.quoted.key.id.startsWith('DAZAI_VERIFIED_'), true);
    assert.equal(item.opts.quoted.message.locationMessage.name, 'DAZAI VERIFIED ✅');
  }
  assert.deepEqual(sent[0].content.contextInfo.mentionedJid, ['1@lid']);
  assert.ok(sent[1].content.image);
  assert.equal(sent[1].content.caption, 'كابشن');
  assert.ok(sent[2].content.sticker);
  assert.ok(sent[3].content.replyButtons);
  assert.ok(sent[4].content.list);
  assert.ok(sent[5].content.interactive);
});

test('Outbound لا يرفق التوثيق برسالة حذف', async () => {
  const sent = [];
  const sock = {
    user: { id: 'bot@s.whatsapp.net' },
    sendMessage: async (jid, content, opts) => {
      sent.push({ jid, content, opts });
      return { key: { id: 'm1' } };
    }
  };
  const out = new Outbound({ sock, logger: null, limits: { minSendIntervalMs: 0, maxMessageLength: 4000 } });
  await out.send('g@g.us', { delete: { id: 'x' } });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].content.contextInfo, undefined);
  assert.equal(sent[0].opts, undefined);
});

test('buildHidetagMessage يحمل اقتباس getVerified مع status@broadcast وparticipant 0@s.whatsapp.net', () => {
  const msg = buildHidetagMessage('تنبيه', ['1@lid'], 5);
  assert.equal(msg.extendedTextMessage.contextInfo.participant, '0@s.whatsapp.net');
  assert.equal(msg.extendedTextMessage.contextInfo.remoteJid, 'status@broadcast');
  assert.equal(msg.extendedTextMessage.contextInfo.stanzaId, 'DAZAI_VERIFIED_5');
  assert.equal(msg.extendedTextMessage.contextInfo.quotedMessage.locationMessage.name, 'DAZAI VERIFIED ✅');
  assert.deepEqual(msg.extendedTextMessage.contextInfo.mentionedJid, ['1@lid']);
});
