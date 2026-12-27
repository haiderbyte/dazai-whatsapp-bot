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

/** سياق الاقتباس (contextInfo) الجاهز للاستخدام مع الرسائل المبنية يدويًا عبر relayMessage */
export function verifiedQuoteContext(now = Date.now()) {
  const quote = buildVerifiedQuote(now);
  return {
    quotedMessage: quote.message,
    stanzaId: quote.key.id,
    participant: '0@s.whatsapp.net',
    remoteJid: quote.key.remoteJid
  };
}

export { ROOT };
