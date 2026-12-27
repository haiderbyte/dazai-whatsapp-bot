import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemberDirectory } from '../src/lib/members.js';

const meta = {
  subject: 'جروب',
  participants: [
    { id: '111111111111111@lid', lid: '111111111111111@lid', phoneNumber: '967711111111@s.whatsapp.net', admin: 'superadmin', notify: 'زيد' },
    { id: '174561094053905@lid', notify: 'مشرف بلا رقم', admin: 'admin' },
    { id: '333333333333333@lid', phoneNumber: '967733333333@s.whatsapp.net' }
  ]
};

test('resolver يحوّل @lid إلى رقم الهاتف ومفتاح موحّد', () => {
  const members = createMemberDirectory({ metadata: meta });
  assert.equal(members.keyOf('111111111111111@lid'), '967711111111@s.whatsapp.net');
  assert.equal(members.keyOf('967711111111:5@s.whatsapp.net'), '967711111111@s.whatsapp.net');
  assert.equal(members.resolve('111111111111111@lid').name, 'زيد');
  assert.equal(members.resolve('111111111111111@lid').admin, 'superadmin');
});

test('resolver يستخدم pushName عند غياب phoneNumber ولا يطبع LID خام', () => {
  const members = createMemberDirectory({ metadata: meta });
  const lidOnly = members.resolve('174561094053905@lid');
  assert.equal(lidOnly.phone, '');
  assert.equal(lidOnly.name, 'مشرف بلا رقم');
  const mm = members.mentionOf('174561094053905@lid');
  assert.equal(mm.text, 'مشرف بلا رقم');
  assert.deepEqual(mm.jids, []);
  assert.equal(members.mentionOf('111111111111111@lid').text, '@967711111111');
});

test('resolver يقبل دفتر pushNames ويعدّ المشرفين مرة واحدة لكل عضو', () => {
  const pushNames = new Map([['333333333333333@lid', 'عضو من الدفتر']]);
  const members = createMemberDirectory({ metadata: meta, pushNames });
  assert.equal(members.resolve('967733333333@s.whatsapp.net').name, 'عضو من الدفتر');
  assert.equal(members.admins().length, 2);
  assert.equal(members.all().length, 3);
});
