/**
 * ملف: test/owner-detect.test.js
 * اختبارات كشف المالك: كل صيغ الرقم (+967، 967، 00967، أرقام عربية)، JID
 *         فيه لاحقة جهاز، معرّفات LID من واتساب متعدد الأجهزة، والتشخيص.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalPhone,
  jidCandidates,
  senderIdentifiers,
  matchOwner,
  isOwner,
  maskPhone,
  isLidJid,
  isPhoneJid
} from '../src/lib/permissions.js';

const PHONE = '967778668253';

test('توحيد صيغ الرقم كلها إلى صورة واحدة', () => {
  for (const input of [
    '+967778668253',
    '967778668253',
    '00967778668253',
    '٠٠٩٦٧٧٧٨٦٦٨٢٥٣',
    '967 778 668 253',
    '967778668253:12'
  ]) {
    assert.equal(canonicalPhone(input), PHONE, `فشل: ${input}`);
  }
  assert.equal(canonicalPhone(''), '');
  assert.equal(canonicalPhone(null), '');
});

test('كشف المالك من JID فيه لاحقة جهاز', () => {
  assert.equal(isOwner([PHONE], `${PHONE}:12@s.whatsapp.net`), true);
  assert.equal(isOwner(['+967 778 668 253'], `${PHONE}@s.whatsapp.net`), true);
  assert.equal(isOwner([PHONE], '967700000001@s.whatsapp.net'), false);
});

test('كشف المالك من معرّفات LID عبر senderPn/participantAlt', () => {
  const message = {
    key: {
      remoteJid: '120363000000000000@g.us',
      participant: '99112233445566@lid',
      participantPn: `${PHONE}@s.whatsapp.net`,
      participantAlt: '99112233445566@lid'
    }
  };
  const ids = senderIdentifiers({ jid: message.key.remoteJid, participant: '99112233445566@lid', message });
  assert.ok(ids.includes('99112233445566@lid'));
  assert.ok(ids.includes(PHONE));
  assert.equal(isOwner([PHONE], ids), true);
});

test('كشف المالك في المحادثة الخاصة', () => {
  const message = { key: { remoteJid: `${PHONE}@s.whatsapp.net`, remoteJidAlt: '99112233445566@lid' } };
  const ids = senderIdentifiers({ jid: message.key.remoteJid, participant: message.key.remoteJid, message });
  assert.equal(isOwner([PHONE], ids), true);
});

test('التشخيص يوضح سبب القبول أو الرفض', () => {
  const ok = matchOwner([PHONE], [`${PHONE}:5@s.whatsapp.net`]);
  assert.equal(ok.isOwner, true);
  assert.equal(ok.matched, PHONE);
  assert.ok(ok.reason.includes(PHONE));
  assert.deepEqual(ok.owners, [PHONE]);

  const no = matchOwner([PHONE], ['967700000001@s.whatsapp.net']);
  assert.equal(no.isOwner, false);
  assert.equal(no.matched, null);
  assert.ok(no.reason.length > 5);

  const empty = matchOwner([], [`${PHONE}@s.whatsapp.net`]);
  assert.equal(empty.isOwner, false);
  assert.ok(empty.reason.includes('فارغة'));
});

test('لا يمنح المالك بالخطأ لرقم قريب', () => {
  assert.equal(isOwner([PHONE], ['967778668254@s.whatsapp.net']), false);
  assert.equal(isOwner([PHONE], ['96777866825@s.whatsapp.net']), false);
  assert.equal(isOwner([PHONE], ['7778668253@s.whatsapp.net']), false);
});

test('أنواع المعرّفات وإخفاء الرقم', () => {
  assert.equal(isLidJid('99112233445566@lid'), true);
  assert.equal(isLidJid(`${PHONE}@s.whatsapp.net`), false);
  assert.equal(isPhoneJid(`${PHONE}@s.whatsapp.net`), true);
  assert.deepEqual(jidCandidates(`${PHONE}:3@s.whatsapp.net`), [
    `${PHONE}:3@s.whatsapp.net`,
    PHONE,
    PHONE
  ].filter((v, i, a) => a.indexOf(v) === i));
  const masked = maskPhone(PHONE);
  assert.ok(!masked.includes(PHONE));
  assert.ok(masked.endsWith('8253'));
});

test('كشف المالك من كل الصيغ المطلوبة والمقارنة دايمًا بالأرقام اللاتينية الدولية', () => {
  const formats = [
    '967778668253',
    '+967778668253',
    '00967778668253',
    '٩٦٧٧٧٨٦٦٨٢٥٣',
    '٠٠٩٦٧٧٧٨٦٦٨٢٥٣',
    '۹۶۷۷۷۸۶۶۸۲۵۳',
    '967 778 668 253',
    '+٩٦٧ ٧٧٨ ٦٦٨ ٢٥٣',
    '967778668253@s.whatsapp.net',
    '967778668253:12@s.whatsapp.net'
  ];
  for (const f of formats) {
    assert.equal(isOwner(['967778668253'], [f]), true, `فشل القبول: ${f}`);
    assert.equal(isOwner([f], ['967778668253@s.whatsapp.net']), true, `فشل التطبيع: ${f}`);
  }
  assert.equal(canonicalPhone('٠٠٩٦٧٧٧٨٦٦٨٢٥٣'), PHONE);
  assert.equal(canonicalPhone('+٩٦٧٧٧٨٦٦٨٢٥٣:7@s.whatsapp.net'), PHONE);
});
