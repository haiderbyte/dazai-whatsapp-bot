/**
 * ملف: src/lib/verified-quote.js
 * الوظيفة: بناء الاقتباس الموثّق الذي يُرفق مع ردود البوت — نفس نسخة أمر .بروفايل
 *         (getVerified) مع remoteJid status@broadcast حتى يطلع رأس الاقتباس
 *         «واتساب للأعمال ✓ • الحالة» وتحته «DAZAI VERIFIED ✅»:
 *         key participants 0@s.whatsapp.net، fromMe false، id DAZAI_VERIFIED_<الوقت>،
 *         locationMessage باسم DAZAI VERIFIED ✅ وصورة مصغرة
 *         (من https://files.catbox.moe/80dv0b.jpg تُجلب وتُخزن مؤقتًا) وvCard.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const THUMB_URL = 'https://files.catbox.moe/80dv0b.jpg';
const THUMB_PATHS = [
  path.join(ROOT, 'assets', 'verified-thumb.jpg'),
  path.join(ROOT, 'assets', 'menu.jpg')
];

/** vCard التوثيق كما في كود .بروفايل الأصلي (getVerified) */
export const VERIFIED_VCARD = `BEGIN:VCARD
VERSION:3.0
N:;𝐃𝐀𝐙𝐀𝐈 𝐁𝐎𝐓;;;
FN:𝐃𝐀𝐙𝐀𝐈 𝐁𝐎𝐓
ORG:DAZAI SYSTEM
item1.TEL;waid=19709001746:+1 (970) 900-1746
item1.X-ABLabel:DAZAI SUPPORT
X-WA-BIZ-DESCRIPTION:Official DAZAI Bot Verified Service
X-WA-BIZ-NAME:𝐃𝐀𝐙𝐀𝐈 𝐁𝐎𝐓
END:VCARD`;

export const VERIFIED_NAME = 'DAZAI VERIFIED ✅';

let cachedThumb = null;
let thumbRefreshStarted = false;

/** يقرأ صورة مصغرة محلية من assets بأمان (احتياطي إن فشل جلب catbox) */
function loadBundledThumb() {
  for (const file of THUMB_PATHS) {
    try {
      const buf = fs.readFileSync(file);
      if (buf?.length) return buf;
    } catch {
      // نجرب المسار التالي
    }
  }
  return null;
}

/**
 * يجلب صورة catbox ويخزّنها في الذاكرة (مرة واحدة، بلا انتظار) —
 * jpegThumbnail يُحدَّث أثناء التشغيل أول ما توصل.
 */
export async function refreshVerifiedThumbnail() {
  try {
    if (typeof fetch !== 'function') return null;
    const res = await fetch(THUMB_URL, {
      signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(8000) : undefined
    });
    if (!res?.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length) {
      cachedThumb = buf;
      return cachedThumb;
    }
  } catch {
    // نرجع للصورة المحلية
  }
  return null;
}

/** يقرأ صورة مصغرة للاقتباس (من assets) مع محاولة جلب catbox في الخلفية */
export function verifiedThumbnail() {
  if (!cachedThumb) cachedThumb = loadBundledThumb();
  if (!thumbRefreshStarted) {
    thumbRefreshStarted = true;
    refreshVerifiedThumbnail().catch(() => {});
  }
  return cachedThumb;
}

/** يبني رسالة الاقتباس الموثّق (WAMessage-like) التي يقتبسها البوت في كل رد */
export function buildVerifiedQuote(now = Date.now()) {
  const thumbnail = verifiedThumbnail();
  const locationMessage = {
    name: VERIFIED_NAME,
    ...(thumbnail ? { jpegThumbnail: thumbnail } : {}),
    vcard: VERIFIED_VCARD
  };
  return {
    key: {
      remoteJid: 'status@broadcast',
      participants: '0@s.whatsapp.net',
      fromMe: false,
      id: `DAZAI_VERIFIED_${now}`
    },
    message: { locationMessage },
    participant: '0@s.whatsapp.net'
  };
}

/** يطبّع رقم/معرّف البوت إلى JID بلا لاحقة جهاز (نبقيها للتوافق) */
export function normalizeUserJid(id) {
  const raw = String(id ?? '').trim();
  if (!raw || !raw.includes('@')) return '';
  return raw.replace(/:\d+@/, '@');
}

/**
 * سياق الاقتباس (contextInfo) الجاهز للاستخدام مع الرسائل المبنية يدويًا عبر
 * relayMessage أو المرفقة داخل محتوى أي رسالة — بنفس اقتباس .بروفايل الأصلي
 * (remoteJid = status@broadcast وparticipant = 0@s.whatsapp.net).
 */
export function verifiedQuoteContext(now = Date.now()) {
  const quote = buildVerifiedQuote(now);
  return {
    quotedMessage: quote.message,
    stanzaId: quote.key.id,
    remoteJid: quote.key.remoteJid,
    participant: quote.participant
  };
}

/**
 * يرفق اقتباس getVerified داخل محتوى الرسالة نفسه (contextInfo) — فيصل التوثيق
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

export { ROOT, THUMB_URL };
