/**
 * ملف: test/contact-and-name.test.js
 * اختبارات 1.9.1: بطاقة جهة الاتصال (vCard) في «.المطور» باسم «دزاري» ورقم
 *         +967778668253، وترقية اسم البوت الافتراضي إلى «دزاري»، وزر «كل الأوامر».
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BOT_CONTACT, buildVcard, buildContactContent, contactDigits } from '../src/lib/contact.js';
import { Outbound } from '../src/lib/outbound.js';
import { validateConfig } from '../src/config.js';
import { buildRegistry } from '../src/commands/index.js';
import { mainMenuSections } from '../src/plugins/general.js';

test('vCard ورسالة contacts تحملان اسم دزاري ورقم +967778668253', () => {
  assert.equal(BOT_CONTACT.name, 'دزاري');
  assert.equal(BOT_CONTACT.phone, '+967778668253');
  assert.equal(contactDigits('+967 778 668 253'), '967778668253');
  const vcard = buildVcard();
  assert.ok(vcard.startsWith('BEGIN:VCARD\nVERSION:3.0\n'));
  assert.ok(vcard.includes('FN:دزاري'));
  assert.ok(vcard.includes('TEL;type=CELL;type=VOICE;waid=967778668253:+967778668253'));
  assert.ok(vcard.endsWith('END:VCARD'));
  const content = buildContactContent();
  assert.equal(content.contacts.displayName, 'دزاري');
  assert.equal(content.contacts.contacts.length, 1);
  assert.ok(content.contacts.contacts[0].vcard.includes('FN:دزاري'));
});

test('Outbound.sendContact يرسل رسالة contacts فعلية', async () => {
  const sent = [];
  const outbound = new Outbound({
    sock: {
      sendMessage: async (jid, content, opts) => {
        sent.push({ jid, content, opts });
        return { key: { id: 'x' } };
      }
    },
    logger: { warn() {} },
    limits: { minSendIntervalMs: 0, maxMessageLength: 4000 }
  });
  await outbound.sendContact('chat@s.whatsapp.net', { name: 'دزاري', phone: '+967778668253' }, { quoted: { key: { id: 'q' } } });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].jid, 'chat@s.whatsapp.net');
  assert.equal(sent[0].content.contacts.displayName, 'دزاري');
  assert.ok(sent[0].content.contacts.contacts[0].vcard.includes('waid=967778668253:+967778668253'));
});

test('أمر .المطور يرسل بطاقة جهة الاتصال بالاسم والرقم', async () => {
  const reg = buildRegistry();
  const cmd = reg.findByName('المطور');
  const sentContacts = [];
  const ctx = {
    cfg: { prefixes: ['.'], botName: 'دزاري' },
    isOwner: false,
    sender: 'u@s.whatsapp.net',
    sendContact: async (contact) => {
      sentContacts.push(contact);
      return null;
    },
    reply: async () => {},
    panel: async () => {}
  };
  await cmd.run(ctx);
  assert.equal(sentContacts.length, 1);
  assert.equal(sentContacts[0].name, 'دزاري');
  assert.equal(sentContacts[0].phone, '+967778668253');
});

test('اسم البوت الافتراضي «دزاري» مع ترقية الاسم القديم «دزاي»', () => {
  const def = validateConfig({ ai: { baseUrl: 'https://example.com' } });
  assert.equal(def.botName, 'دزاري');
  const old = validateConfig({ botName: 'دزاي', ai: { baseUrl: 'https://example.com' } });
  assert.equal(old.botName, 'دزاري');
  const custom = validateConfig({ botName: 'بوت محمد', ai: { baseUrl: 'https://example.com' } });
  assert.equal(custom.botName, 'بوت محمد');
});

test('القائمة الرئيسية فيها زر «كل الأوامر» يفتح النص الكامل', () => {
  const sections = mainMenuSections({ isOwner: true, isGroup: true, isAdmin: true });
  const rows = sections.flatMap((s) => s.rows || []);
  const allRow = rows.find((r) => r.id === 'menu:text');
  assert.ok(allRow, 'زر كل الأوامر غير موجود');
  assert.ok(allRow.title.includes('كل الأوامر'));
  assert.ok(rows.length <= 10);
});
