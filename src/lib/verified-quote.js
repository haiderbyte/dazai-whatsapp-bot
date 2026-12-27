/**
 * ملف: src/lib/verified-quote.js
 * الوظيفة: بناء الاقتباس المزوّخ «DAZAI VERIFIED» الذي يُرفق مع ردود البوت
 *         (locationMessage بصورة مصغرة + اسم DAZAI VERIFIED).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const THUMB_PATHS = [
  path.join(ROOT, 'assets', 'verified-thumb.jpg'),
  path.join(ROOT, 'assets', 'menu.jpg')
];

let cachedThumb = null;

/** يقرأ صورة مصغرة للاقتباس (من assets) بأمان */
export function verifiedThumbnail() {
  if (cachedThumb) return cachedThumb;
  for (const file of THUMB_PATHS) {
    try {
      const buf = fs.readFileSync(file);
      if (buf?.length) {
        cachedThumb = buf;
        return cachedThumb;
      }
    } catch {
      // نجرب المسار التالي
    }
  }
  cachedThumb = null;
  return null;
}

/** يبني رسالة الاقتباس المزوّخة (WAMessage-like) التي يقتبسها البوت في كل رد */
export function buildVerifiedQuote(now = Date.now()) {
  const thumbnail = verifiedThumbnail();
  const locationMessage = {
    degreesLatitude: 0,
    degreesLongitude: 0,
    name: 'DAZAI VERIFIED ✅',
    address: 'دزاري — البوت الموثّق',
    ...(thumbnail ? { jpegThumbnail: thumbnail } : {})
  };
  return {
    key: {
      fromMe: true,
      remoteJid: 'status@broadcast',
      id: `DAZAI-VERIFIED-${now}`
    },
    message: { locationMessage }
  };
}

/** يطبّع رقم/معرّف البوت إلى JID بلا لاحقة جهاز (9677...:12@s.whatsapp.net ← 9677...@s.whatsapp.net) */
export function normalizeUserJid(id) {
  const raw = String(id ?? '').trim();
  if (!raw || !raw.includes('@')) return '';
  return raw.replace(/:\d+@/, '@');
}

/**
 * سياق الاقتباس (contextInfo) الجاهز للاستخدام مع الرسائل المبنية يدويًا عبر relayMessage
 * أو المرفقة داخل محتوى أي رسالة. participant هو معرّف البوت نفسه ليظهر التوثيق
 * بنفس شكل اقتباس الأمر (واتساب للأعمال + الشعار الأزرق) في كل الردود.
 */
export function verifiedQuoteContext(now = Date.now(), participant = '0@s.whatsapp.net') {
  const quote = buildVerifiedQuote(now);
  return {
    quotedMessage: quote.message,
    stanzaId: quote.key.id,
    participant: normalizeUserJid(participant) || '0@s.whatsapp.net',
    remoteJid: quote.key.remoteJid
  };
}

/**
 * يرفق اقتباس DAZAI VERIFIED داخل محتوى الرسالة نفسه (contextInfo) — فيصل التوثيق
 * مع كل أنواع الرسائل: النص والصورة والفيديو والصوت والملصق وجهة الاتصال والأزرار
 * والقائمة والرسالة التفاعلية — حتى لو تجاهل المسار خيار quoted في الإرسال.
 * رسائل النظام (حذف/تفاعل) لا يُرفق بها شيء.
 */
export function attachVerifiedContext(content, contextInfo) {
  if (!content || typeof content !== 'object' || !contextInfo) return content;
  if ('delete' in content || 'react' in content || 'pin' in content || 'keep' in content || 'unkeep' in content) {
    return content;
  }
  return {
    ...content,
    contextInfo: { ...(content.contextInfo || {}), ...contextInfo }
  };
}

export { ROOT };
