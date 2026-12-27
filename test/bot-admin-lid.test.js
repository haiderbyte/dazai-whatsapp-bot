import test from 'node:test';
import assert from 'node:assert/strict';
import {
  botIdentifiers,
  participantIdentifiers,
  isGroupAdmin,
  isBotAdmin,
  setBotIdentity
} from '../src/lib/permissions.js';

// Baileys 7.3: participants قد تأتي بمعرّف @lid والرقم في phoneNumber،
// وsock.user فيه id (برقم الهاتف وربما بلاحقة جهاز) وlid منفصل.
const lidMeta = {
  id: '120363000000000000@g.us',
  owner: '967711111111@s.whatsapp.net',
  participants: [
    { id: '159266497376496@lid', phoneNumber: '967711111111@s.whatsapp.net', admin: 'superadmin' },
    { id: '111111111111111@lid', admin: 'admin' },
    { id: '222222222222222@lid' }
  ]
};

test('معرّفات البوت تجمع id وlid وjid وphoneNumber', () => {
  const ids = botIdentifiers({
    id: '967778668253:12@s.whatsapp.net',
    lid: '111111111111111@lid',
    jid: '967778668253@s.whatsapp.net'
  });
  assert.ok(ids.includes('967778668253:12@s.whatsapp.net'));
  assert.ok(ids.includes('967778668253@s.whatsapp.net'));
  assert.ok(ids.includes('111111111111111@lid'));
  assert.ok(ids.includes('111111111111111'));
});

test('البوت يتعرف على نفسه مشرفاً عبر lid رغم أن user.id رقم هاتف:', () => {
  const sockUser = { id: '967778668253:7@s.whatsapp.net', lid: '111111111111111@lid' };
  assert.equal(isBotAdmin(lidMeta, sockUser), true);
  assert.equal(isBotAdmin(lidMeta, botIdentifiers(sockUser)), true);
});

test('البوت يتعرف على نفسه مشرفاً عبر phoneNumber داخل participant', () => {
  const meta = {
    participants: [{ id: '999999999999999@lid', phoneNumber: '967778668253@s.whatsapp.net', admin: 'admin' }]
  };
  const sockUser = { id: '967778668253:3@s.whatsapp.net' };
  assert.equal(isBotAdmin(meta, sockUser), true);
});

test('البوت المتعرّف عبر lid في user.id بدون لاحقة جهاز', () => {
  const meta = { participants: [{ id: '111111111111111@lid', admin: 'admin' }] };
  assert.equal(isBotAdmin(meta, { id: '111111111111111@lid' }), true);
  assert.equal(isBotAdmin(meta, { id: '111111111111111:5@lid' }), true);
});

test('العضو غير المشرف لا يُعتبر مشرفاً حتى لو تطابق lid', () => {
  const meta = { participants: [{ id: '222222222222222@lid' }] };
  assert.equal(isBotAdmin(meta, { id: '222222222222222@lid' }), false);
  assert.equal(isGroupAdmin(meta, '222222222222222@lid'), false);
});

test('حقول صلاحيات بديلة isAdmin/isSuperAdmin والحالة null', () => {
  const meta = {
    participants: [
      { id: '333333333333333@lid', admin: null, isAdmin: true },
      { id: '444444444444444@lid', admin: 'superadmin' }
    ]
  };
  assert.equal(isGroupAdmin(meta, '333333333333333@lid'), true);
  assert.equal(isGroupAdmin(meta, '444444444444444@lid'), true);
});

test('معرّفات المشارك تشمل lid/phoneNumber/jid/pn', () => {
  const ids = participantIdentifiers({
    id: '555555555555555@lid',
    lid: '666666666666666@lid',
    phoneNumber: '967700000001:2@s.whatsapp.net',
    pn: '967700000002@s.whatsapp.net'
  });
  assert.ok(ids.includes('555555555555555@lid'));
  assert.ok(ids.includes('666666666666666@lid'));
  assert.ok(ids.includes('967700000001'));
  assert.ok(ids.includes('967700000002'));
});

test('تسجيل هوية البوت من sock.user (lid) يجعل isBotAdmin ينجح بالمعرّف النصي وحده', () => {
  setBotIdentity({ id: '967778668253:12@s.whatsapp.net', lid: '111111111111111@lid' });
  try {
    assert.equal(isBotAdmin(lidMeta, '967778668253:12@s.whatsapp.net'), true);
  } finally {
    setBotIdentity(null);
  }
  assert.equal(isBotAdmin(lidMeta, '967778668253:12@s.whatsapp.net'), false);
});
