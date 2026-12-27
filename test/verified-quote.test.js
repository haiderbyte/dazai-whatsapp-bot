import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVerifiedQuote, verifiedThumbnail, verifiedQuoteContext, normalizeUserJid, attachVerifiedContext } from '../src/lib/verified-quote.js';
import { Outbound } from '../src/lib/outbound.js';
import { buildHidetagMessage } from '../src/plugins/hidetag.js';

test('الاقتباس المزوّخ DAZAI VERIFIED يحتوي locationMessage وصورة مصغرة', () => {
  const q = buildVerifiedQuote(123);
  assert.equal(q.key.id, 'DAZAI-VERIFIED-123');
  assert.ok(q.message.locationMessage);
  assert.ok(q.message.locationMessage.name.includes('DAZAI VERIFIED'));
  assert.ok(verifiedThumbnail()?.length > 0);
  assert.ok(q.message.locationMessage.jpegThumbnail?.length > 0);
});

test('normalizeUserJid يزيل لاحقة الجهاز، و verifiedQuoteContext يستخدم participant الممرر', () => {
  assert.equal(normalizeUserJid('967778668253:12@s.whatsapp.net'), '967778668253@s.whatsapp.net');
  assert.equal(normalizeUserJid(''), '');
  const ctx = verifiedQuoteContext(321, '967778668253:4@s.whatsapp.net');
  assert.equal(ctx.participant, '967778668253@s.whatsapp.net');
  assert.equal(ctx.stanzaId, 'DAZAI-VERIFIED-321');
  assert.equal(ctx.remoteJid, 'status@broadcast');
  assert.ok(ctx.quotedMessage.locationMessage.name.includes('DAZAI VERIFIED'));
});

test('attachVerifiedContext يدمج السياق في أي نوع محتوى ويحافظ على externalAdReply ولا يلمس الحذف', () => {
  const ctx = verifiedQuoteContext(10, 'bot@s.whatsapp.net');
  const interactive = attachVerifiedContext({ interactive: { body: 'x', nativeFlow: { buttons: [] } } }, ctx);
  assert.ok(interactive.interactive);
  assert.equal(interactive.contextInfo.stanzaId, 'DAZAI-VERIFIED-10');
  const withAd = attachVerifiedContext(
    { text: 'مرحبا', contextInfo: { externalAdReply: { title: 'T' } } },
    ctx
  );
  assert.equal(withAd.contextInfo.externalAdReply.title, 'T');
  assert.equal(withAd.contextInfo.quotedMessage.locationMessage.name.includes('DAZAI VERIFIED'), true);
  assert.deepEqual(attachVerifiedContext({ delete: { id: '1' } }, ctx), { delete: { id: '1' } });
});

test('Outbound يرفق اقتباس DAZAI VERIFIED داخل المحتوى لكل الأنواع (نص/صورة/ملصق/أزرار/قائمة/تفاعلية)', async () => {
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
    assert.ok(ci.quotedMessage.locationMessage.name.includes('DAZAI VERIFIED'));
    assert.equal(ci.participant, '967778668253@s.whatsapp.net');
    assert.equal(ci.remoteJid, 'status@broadcast');
    assert.ok(item.opts.quoted.message.locationMessage.name.includes('DAZAI VERIFIED'));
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

test('buildHidetagMessage يستخدم participant البوت نفسه', () => {
  const msg = buildHidetagMessage('تنبيه', ['1@lid'], 5, '967778668253:2@s.whatsapp.net');
  assert.equal(msg.extendedTextMessage.contextInfo.participant, '967778668253@s.whatsapp.net');
  assert.equal(msg.extendedTextMessage.contextInfo.stanzaId, 'DAZAI-VERIFIED-5');
  assert.deepEqual(msg.extendedTextMessage.contextInfo.mentionedJid, ['1@lid']);
});
