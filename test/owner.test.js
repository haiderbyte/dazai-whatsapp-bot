/**
 * ملف: test/owner.test.js
 * اختبارات حماية أوامر المالك: وجودها في السجل بوسم ownerOnly، حماية أوامر
 *         المجموعة افتراضيًا، واستخراج الجهة من الإشارة/الرقم/المجموعة.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import { canRunAdminCommand } from '../src/lib/permissions.js';
import { resolveAccessTarget } from '../src/plugins/owner.js';

test('أوامر التحكم موجودة ومحمية بـ ownerOnly', () => {
  const reg = buildRegistry();
  for (const name of [
    'تحديث',
    'اعاده_تشغيل',
    'اعدادات',
    'سمح',
    'حظر',
    'الغاء_حظر',
    'الغاء_سماح',
    'قائمه_المحظورين',
    'قائمه_المسموحين',
    'شخصيه'
  ]) {
    const cmd = reg.findByName(name);
    assert.ok(cmd, `أمر ناقص: ${name}`);
    assert.equal(cmd.ownerOnly, true, `غير محمي: ${name}`);
    assert.equal(cmd.category, 'owner');
  }
});

test('أمر «.المطور» متاح للجميع وليس محميًا', () => {
  const reg = buildRegistry();
  const cmd = reg.findByName('المطور');
  assert.ok(cmd);
  assert.notEqual(cmd.ownerOnly, true);
  assert.equal(cmd.category, 'general');
});

test('أوامر إدارة المجموعة adminOnly وgroupOnly', () => {
  const reg = buildRegistry();
  for (const name of ['ترحيب', 'منع_الروابط', 'طرد', 'ترقيه', 'تنزيل', 'تاك_الكل', 'قفل', 'الرابط']) {
    const cmd = reg.findByName(name);
    assert.ok(cmd, `أمر ناقص: ${name}`);
    assert.equal(cmd.adminOnly, true);
    assert.equal(cmd.groupOnly, true);
  }
});

test('حماية أوامر المجموعة: للمالك فقط افتراضيًا', () => {
  const owners = ['967700000000'];
  const metadata = {
    participants: [
      { id: '967700000001@s.whatsapp.net', admin: 'admin' },
      { id: '967700000002@s.whatsapp.net' }
    ]
  };
  const adminJid = '967700000001@s.whatsapp.net';
  const ownerJid = '967700000000@s.whatsapp.net';
  assert.equal(canRunAdminCommand({ metadata, senderJid: adminJid, owners }), false);
  assert.equal(canRunAdminCommand({ metadata, senderJid: ownerJid, owners }), true);
  assert.equal(canRunAdminCommand({ metadata, senderJid: adminJid, owners, ownerOnlyGroupAdmin: false }), true);
  assert.equal(
    canRunAdminCommand({ metadata, senderJid: '967700000002@s.whatsapp.net', owners, ownerOnlyGroupAdmin: false }),
    false
  );
});

test('استخراج جهة السمح/الحظر من الإشارة أو الرد أو الرقم أو المجموعة', () => {
  const base = { jid: 'g1@g.us', args: [], rest: '', mentions: [], quotedParticipant: null };
  assert.equal(resolveAccessTarget({ ...base, mentions: ['u@s.whatsapp.net'] }), 'u@s.whatsapp.net');
  assert.equal(resolveAccessTarget({ ...base, quotedParticipant: 'q@s.whatsapp.net' }), 'q@s.whatsapp.net');
  assert.equal(resolveAccessTarget({ ...base, args: ['967711111111'], rest: '967711111111' }), '967711111111');
  assert.equal(resolveAccessTarget({ ...base, args: ['المجموعة'], rest: 'المجموعة' }), 'g1@g.us');
  assert.equal(resolveAccessTarget(base), null);
});
