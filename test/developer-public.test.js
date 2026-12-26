/**
 * ملف: test/developer-public.test.js
 * اختبارات 1.10.1: «.المطور» (ومرادفاته) أمر عام واحد فقط في about.js —
 *         لا نسخة محمية مكررة في owner.js — ويرسل بطاقة جهة اتصال لأي مرسل
 *         غير مالك، بينما «.اوامر مطور» يبقى للمالك فقط.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import { ownerCommands } from '../src/plugins/owner.js';
import { aboutCommands } from '../src/plugins/about.js';
import { buildVcard, contactDigits } from '../src/lib/contact.js';

test('لا يوجد أمر «المطور» محمي مكرر في owner.js', () => {
  assert.equal(ownerCommands.some((c) => c.id === 'developer'), false);
  assert.equal(ownerCommands.some((c) => (c.aliases || []).includes('المطور')), false);
  const aboutDev = aboutCommands.find((c) => c.id === 'developer');
  assert.ok(aboutDev);
  assert.notEqual(aboutDev.ownerOnly, true);
  assert.equal(aboutDev.adminOnly, undefined);
  assert.equal(aboutDev.category, 'general');

  const reg = buildRegistry();
  const all = reg.list.filter((c) => c.id === 'developer');
  assert.equal(all.length, 1);
  assert.equal(all[0], aboutDev);
  assert.equal(reg.list.some((c) => c.ownerOnly && (c.aliases || []).includes('المطور')), false);
});

test('«.المطور» ومرادفاته تُحلّ لأمر عام واحد غير محمي', () => {
  const reg = buildRegistry();
  for (const word of ['المطور', 'مطور', 'المالك', 'owner', 'creator', 'dev']) {
    const resolved = reg.resolveCommandText(word);
    assert.ok(resolved, `لم يُحل: ${word}`);
    assert.equal(resolved.command.id, 'developer');
    assert.notEqual(resolved.command.ownerOnly, true, `بقي محميًا: ${word}`);
    assert.notEqual(resolved.command.adminOnly, true, `بقي للمشرفين: ${word}`);
  }
  for (const text of ['المطور', 'اوامر مطور', 'اوامر_المطور', 'اوامر المطور']) {
    const got = reg.resolveCommandText(text).command.id;
    assert.equal(got, text === 'المطور' ? 'developer' : 'devCommands', `خطأ في: ${text}`);
  }
  const devList = reg.findById('devCommands');
  assert.equal(devList.ownerOnly, true);
  assert.equal(devList.category, 'owner');
});

test('مرسل غير مالك يشغّل .المطور فيستلم بطاقة جهة الاتصال بلا رسالة صلاحيات', async () => {
  const reg = buildRegistry();
  const resolved = reg.resolveCommandText('المطور');
  const cmd = resolved.command;
  const sent = [];
  let permissionReplies = 0;
  const ctx = {
    cfg: { prefixes: ['.'], botName: 'دزاري', version: '1.10.1' },
    isOwner: false,
    sender: '967700000001@s.whatsapp.net',
    sendContact: async (contact) => {
      sent.push(contact);
      return null;
    },
    reply: async (text) => {
      if (String(text).includes('للمالك') || String(text).includes('صلاحيات')) permissionReplies += 1;
    },
    panel: async () => {}
  };
  // نفس فحص الصلاحيات في handler قبل تشغيل الأمر
  assert.equal(Boolean(cmd.ownerOnly && !ctx.isOwner), false);
  assert.equal(Boolean(cmd.adminOnly && !ctx.isOwner), false);
  await cmd.run(ctx);
  assert.equal(permissionReplies, 0);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].name, 'دزاري');
  assert.equal(sent[0].phone, '+967778668253');
  const vcard = buildVcard(sent[0]);
  assert.ok(vcard.includes('BEGIN:VCARD'));
  assert.ok(vcard.includes('FN:') && vcard.includes('دزاري'));
  assert.equal(contactDigits(sent[0].phone), '967778668253');
});
