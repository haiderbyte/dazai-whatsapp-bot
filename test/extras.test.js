/**
 * ملف: test/extras.test.js
 * اختبارات إضافات 1.8.0 (المستوحاة من LoliBot-MD): السلوت، ترميز Base64،
 * مولّد كلمة السر، أوامر إدارة المجموعة الجديدة وتسجيلها في السجل.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SLOT_SYMBOLS,
  spinSlots,
  slotOutcome,
  encodeBase64,
  decodeBase64,
  generatePassword
} from '../src/plugins/extras.js';
import { buildRegistry } from '../src/commands/index.js';

test('سلوت: ثلاث متشابهة جاكبوت واثنتان ربح', () => {
  assert.deepEqual(spinSlots(() => 0), [SLOT_SYMBOLS[0], SLOT_SYMBOLS[0], SLOT_SYMBOLS[0]]);
  assert.equal(slotOutcome(['🍒', '🍒', '🍒']).tier, 'jackpot');
  assert.equal(slotOutcome(['🍒', '🍒', '⭐']).tier, 'win');
  assert.equal(slotOutcome(['🍒', '⭐', '💎']).tier, 'lose');
});

test('ترميز Base64: عربي ولاتيني وفك صحيح ورفض غير الصالح', () => {
  for (const text of ['مرحبا بالعالم', 'hello world', 'دزاي 1.8.0 🎰']) {
    const enc = encodeBase64(text);
    assert.equal(decodeBase64(enc), text);
  }
  assert.equal(decodeBase64(''), null);
  assert.equal(decodeBase64('!!!not base64!!!'), null);
});

test('مولّد كلمة السر: الطول المطلوب وحدوده ومحارف آمنة', () => {
  const p = generatePassword(16);
  assert.equal(p.length, 16);
  assert.equal(generatePassword(3).length, 8);
  assert.equal(generatePassword(999).length, 64);
  assert.match(p, /^[A-Za-z0-9!@#$%&*?]+$/);
  assert.notEqual(generatePassword(16), generatePassword(16));
});

test('أوامر 1.8.0 مسجّلة بلا تعارض', () => {
  const reg = buildRegistry();
  assert.equal(reg.findByName('سلوت').id, 'slot');
  assert.equal(reg.findByName('ترميز').id, 'encode');
  assert.equal(reg.findByName('كلمه سر').id, 'password');
  assert.equal(reg.findByName('اسم المجموعه').id, 'groupName');
  assert.equal(reg.findByName('وصف المجموعه').id, 'groupDesc');
  assert.equal(reg.findByName('اعاده الرابط').id, 'resetLink');
  assert.equal(reg.findByName('مشرفين').id, 'staff');
  assert.equal(reg.resolveCommandText('سلوت').command.id, 'slot');
  assert.equal(reg.resolveCommandText('ترميز تشفير مرحبا').command.id, 'encode');
});

test('أوامر إدارة المجموعة تستخدم واجهة Baileys الصحيحة', async () => {
  const reg = buildRegistry();
  const calls = [];
  const ctx = {
    cfg: { prefixes: ['.'], botName: 'دزاي' },
    jid: '123@g.us',
    rest: 'اسم جديد',
    args: ['اسم', 'جديد'],
    isOwner: true,
    isAdmin: true,
    metadata: { participants: [{ id: '111@s.whatsapp.net', admin: 'admin' }, { id: '222@s.whatsapp.net' }] },
    sock: {
      groupUpdateSubject: async (jid, name) => calls.push(['name', jid, name]),
      groupUpdateDescription: async (jid, desc) => calls.push(['desc', jid, desc]),
      groupRevokeInvite: async (jid) => {
        calls.push(['revoke', jid]);
        return 'ABC123';
      }
    },
    panel: (title, lines) => ({ title, lines }),
    reply: (text, opts) => ({ text, opts })
  };
  const r1 = await reg.findById('groupName').run(ctx);
  assert.equal(r1.title, '🏷️ اسم المجموعة');
  assert.deepEqual(calls[0], ['name', '123@g.us', 'اسم جديد']);

  const r2 = await reg.findById('groupDesc').run(ctx);
  assert.equal(r2.title, '📝 وصف المجموعة');
  assert.deepEqual(calls[1], ['desc', '123@g.us', 'اسم جديد']);

  const r3 = await reg.findById('resetLink').run(ctx);
  assert.ok(r3.lines[0].includes('https://chat.whatsapp.com/ABC123'));

  const r4 = await reg.findById('staff').run({ ...ctx, rest: '' });
  assert.ok(r4.text.includes('@111'));
  assert.ok(!r4.text.includes('@222'));
  assert.deepEqual(r4.opts.mentions, ['111@s.whatsapp.net']);
});
