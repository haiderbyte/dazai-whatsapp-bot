/**
 * ملف: src/lib/contact.js
 * الوظيفة: بناء بطاقة جهة اتصال (vCard) وإرسالها كرسالة contacts في واتساب.
 *         يُستخدم في أمر «.المطور» لإرسال بطاقة «دزاري» برقم +967778668253.
 */

/** بيانات بطاقة البوت (الاسم والرقم) */
export const BOT_CONTACT = Object.freeze({
  name: 'دزاري',
  phone: '+967778668253'
});

/** أرقام الهاتف فقط (لـ waid في vCard) */
export function contactDigits(phone) {
  return String(phone ?? '').replace(/\D/g, '');
}

/** ينشئ نص vCard صالحًا لجهة اتصال واتساب */
export function buildVcard({ name = BOT_CONTACT.name, phone = BOT_CONTACT.phone } = {}) {
  const displayName = String(name || BOT_CONTACT.name).trim();
  const tel = String(phone || BOT_CONTACT.phone).trim();
  const waid = contactDigits(tel);
  return [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${displayName}`,
    `N:;${displayName};;;`,
    `TEL;type=CELL;type=VOICE;waid=${waid}:${tel}`,
    'END:VCARD'
  ].join('\n');
}

/** محتوى رسالة contacts في Baileys (بطاقة جهة اتصال) */
export function buildContactContent({ name = BOT_CONTACT.name, phone = BOT_CONTACT.phone } = {}) {
  const displayName = String(name || BOT_CONTACT.name).trim();
  const tel = String(phone || BOT_CONTACT.phone).trim();
  return {
    contacts: {
      displayName,
      contacts: [{ vcard: buildVcard({ name: displayName, phone: tel }) }]
    }
  };
}
