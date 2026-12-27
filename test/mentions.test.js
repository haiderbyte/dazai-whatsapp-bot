/**
 * ملف: test/mentions.test.js
 * اختبارات 1.10.13: إشارات المجموعة (منشن علني .منشن ومخفي .مخفي ومعلومات المجموعة)
 * متوافقة مع Baileys 7.3 ومعرّفات @lid: المعرّف في نص الرسالة (@رقم) هو نفسه
 * الموجود في mentionedJid، ونفضّل phoneNumber حتى يترجمه واتساب لاسم بدل رقم LID خام.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { participantMentions, chunkMentions, adminCommands } from '../src/plugins/admin.js';

const LID_GROUP = {
  addressingMode: 'lid',
  subject: 'مجموعة التجربة',
  owner: '111111111111111@lid',
  participants: [
    { id: '111111111111111@lid', lid: '111111111111111@lid', phoneNumber: '967711111111@s.whatsapp.net', admin: 'superadmin' },
    { id: '222222222222222@lid', lid: '222222222222222@lid', phoneNumber: '967722222222@s.whatsapp.net', admin: 'admin' },
    { id: '333333333333333@lid', phoneNumber: '967733333333@s.whatsapp.net', admin: null },
    '444444444444444@lid'
  ]
};

const makeCtx = ({ metadata, rest = '' }) => {
  const sends = [];
  return {
    sends,
    ctx: {
      jid: 'g@g.us',
      sender: '967711111111@s.whatsapp.net',
      isOwner: true,
      isGroup: true,
      isAdmin: true,
      metadata,
      rest,
      args: rest ? rest.split(/\s+/) : [],
      reply: async (body, opts = {}) => sends.push({ body, opts }),
      outbound: {
        sendText: async (jid, body, opts = {}) => sends.push({ jid, body, opts })
      }
    }
  };
};

/** كل إشارة في mentions لها @رقم مطابق في نص الرسالة */
const assertMentionsMatchText = (body, mentions) => {
  for (const jid of mentions) {
    const num = String(jid).split('@')[0];
    assert.ok(body.includes(`@${num}`), `النص ما فيه @${num} المطابق لـ${jid}`);
  }
};

test('participantMentions يفضّل phoneNumber ثم lid ثم id ويمنع التكرار', () => {
  const list = participantMentions(LID_GROUP);
  assert.equal(list.length, 4);
  // phoneNumber موجود → هو المعرّف المستخدم في النص وmentions
  assert.equal(list[0].jid, '967711111111@s.whatsapp.net');
  assert.equal(list[0].user, '967711111111');
  assert.equal(list[0].lid, '111111111111111@lid');
  assert.equal(list[0].admin, 'superadmin');
  // بلا phoneNumber → يرجع لمعرّف LID
  assert.equal(list[3].jid, '444444444444444@lid');
  assert.equal(list[3].user, '444444444444444');
  // بلا id ولا lid → phoneNumber
  const pnOnly = participantMentions({ participants: [{ phoneNumber: '967744444444@s.whatsapp.net' }] });
  assert.equal(pnOnly[0].jid, '967744444444@s.whatsapp.net');
  // نفس العضو بشكلين → مرة واحدة
  const dup = participantMentions({
    participants: [
      { id: '555@lid', phoneNumber: '967755555555@s.whatsapp.net' },
      { id: '555@lid' }
    ]
  });
  assert.equal(dup.length, 1);
  // بلا أي معرّف → يُتجاهل
  assert.equal(participantMentions({ participants: [{}, null] }).length, 0);
});

test('chunkMentions يقسّم القوائم الكبيرة لدفعات', () => {
  const list = Array.from({ length: 95 }, (_, i) => ({ jid: `${i}@lid`, user: String(i) }));
  const chunks = chunkMentions(list, 40);
  assert.deepEqual(chunks.map((c) => c.length), [40, 40, 15]);
});

test('.منشن يطبع @رقم مطابق لـmentions لكل الأعضاء (ويرجّع phoneNumber بدل LID خام)', async () => {
  const cmd = adminCommands.find((c) => c.id === 'tagAll');
  const { ctx, sends } = makeCtx({ metadata: LID_GROUP, rest: 'اجتماع الليلة' });
  await cmd.run(ctx);
  assert.equal(sends.length, 1);
  const { body, opts } = sends[0];
  assert.ok(body.includes('اجتماع الليلة'));
  assert.ok(body.includes('@967711111111'));
  assert.ok(body.includes('@967733333333'));
  assert.ok(!body.includes('@111111111111111'), 'ما نطبع رقم LID خام لعضو له phoneNumber');
  assert.deepEqual(opts.mentions, [
    '967711111111@s.whatsapp.net',
    '967722222222@s.whatsapp.net',
    '967733333333@s.whatsapp.net',
    '444444444444444@lid'
  ]);
  assertMentionsMatchText(body, opts.mentions);
});

test('.مخفي يرسل النص بلا @ ظاهرة لكن مع mentions لكل الأعضاء', async () => {
  const cmd = adminCommands.find((c) => c.id === 'hideTag');
  const { ctx, sends } = makeCtx({ metadata: LID_GROUP, rest: 'تنبيه سري' });
  await cmd.run(ctx);
  assert.equal(sends.length, 1);
  assert.equal(sends[0].body, 'تنبيه سري');
  assert.ok(!sends[0].body.includes('@'));
  assert.equal(sends[0].opts.mentions.length, 4);
  assert.equal(sends[0].opts.mentions[0], '967711111111@s.whatsapp.net');
});

test('.منشن مع مجموعة كبيرة يقسّم الإشارات لدفعات (40 في الرسالة)', async () => {
  const big = {
    participants: Array.from({ length: 45 }, (_, i) => ({
      id: `${100000000000000 + i}@lid`,
      phoneNumber: `9677${String(i).padStart(8, '0')}@s.whatsapp.net`
    }))
  };
  const cmd = adminCommands.find((c) => c.id === 'tagAll');
  const { ctx, sends } = makeCtx({ metadata: big, rest: 'تنبيه' });
  await cmd.run(ctx);
  assert.equal(sends.length, 2);
  assert.equal(sends[0].opts.mentions.length, 40);
  assert.equal(sends[1].opts.mentions.length, 5);
  assertMentionsMatchText(sends[0].body, sends[0].opts.mentions);
  assertMentionsMatchText(sends[1].body, sends[1].opts.mentions);
  assert.ok(sends[1].body.includes('(2/2)'));
});

test('.معلومات_المجموعه تستخدم إشارات phoneNumber وتطابق النص', async () => {
  const cmd = adminCommands.find((c) => c.id === 'groupInfo');
  const { ctx, sends } = makeCtx({ metadata: LID_GROUP });
  await cmd.run(ctx);
  assert.equal(sends.length, 1);
  const { body, opts } = sends[0];
  assert.ok(body.includes('@967711111111'));
  assert.ok(body.includes('@967722222222'));
  assert.ok(opts.mentions.includes('967711111111@s.whatsapp.net'));
  assertMentionsMatchText(body, opts.mentions);
});
