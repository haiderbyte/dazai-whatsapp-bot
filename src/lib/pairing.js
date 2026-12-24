/**
 * ملف: src/lib/pairing.js
 * الوظيفة: أدوات الربط برقم الهاتف: تنظيف الرقم الدولي والتحقق منه،
 *         صياغة خطوات كود الربط بالعربية للطرفية، وسؤال الرقم عند أول تشغيل.
 */

// نص خطوة واتساب كما تُعرض للمستخدم في الطرفية
export const PAIRING_STEPS = 'افتح واتساب ← الأجهزة المرتبطة ← ربط جهاز ← ربط برقم الهاتف';

export const PHONE_PROMPT =
  '\nأدخل رقم البوت بصيغة دولية بلا + أو مسافات (مثال: 967778668253)،\n' +
  'أو اتركه فارغًا للربط برمز QR: ';

export const INVALID_PHONE_MESSAGE =
  'رقم غير صالح — اكتب رقم البوت بصيغة دولية من 7 إلى 15 رقمًا بلا + أو مسافات (مثال: 967778668253).';

export const QR_FALLBACK_NOTICE = [
  'لم يتوفر رقم للبوت، فسيتم الربط برمز QR.',
  'امسح الرمز من: واتساب ← الأجهزة المرتبطة ← ربط جهاز.',
  'لربط أسهل بكود رقم الهاتف: ضع BOT_PHONE=967xxxxxxxxx في .env ثم أعد التشغيل.'
].join('\n');

export const PAIRING_FAILED_NOTICE = [
  'رفض واتساب كود الربط ثلاث مرات.',
  'تأكد أن BOT_PHONE هو رقم البوت نفسه بصيغة دولية بلا + أو مسافات،',
  'أو أزل BOT_PHONE وأعد التشغيل للربط برمز QR.'
].join('\n');

// يحوّل الأرقام العربية والهندية/الفارسية إلى أرقام إنجليزية
export function toEnglishDigits(text) {
  return String(text ?? '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * ينظّف رقم الهاتف للإرسال إلى requestPairingCode: أرقام فقط بصيغة دولية.
 * يزيل + والمسافات والشرطات، ويحوّل 00 في البداية (مفتاح الخروج الدولي).
 */
export function normalizePhone(raw) {
  let digits = toEnglishDigits(raw).replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  return digits;
}

// رقم دولي صالح: من 7 إلى 15 رقمًا ولا يبدأ بصفر (E.164)
export function isValidPhone(phone) {
  return typeof phone === 'string' && /^[1-9]\d{6,14}$/.test(phone);
}

/** نص خطوات الربط الذي يُطبع مع الكود (8 أحرف/أرقام) */
export function formatPairingInstructions({ phone, code } = {}) {
  return [
    '',
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    `  ربط بوت واتساب برقم الهاتف: ${phone}`,
    '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━',
    '',
    `1) ${PAIRING_STEPS}`,
    '2) ثم اكتب الكود التالي في هاتفك:',
    '',
    `        ${code}`,
    '',
    '• الكود 8 أحرف/أرقام ويصلح لمحاولة واحدة خلال دقائق.',
    '• بعد اختيار «ربط برقم الهاتف» يظهر حقل إدخال الكود في واتساب.',
    '• بعد الربط تُحفظ الجلسة تلقائيًا ولن يُطلب الكود مرة أخرى.',
    ''
  ].join('\n');
}

/**
 * يسأل عن رقم البوت في الطرفية (3 محاولات):
 * - إدخال رقم صالح → يُرجع الرقم منظّفًا
 * - إدخال فارغ → يُرجع '' (يعني استخدم QR)
 * - ثلاث محاولات خاطئة → يُرجع '' (يعني استخدم QR)
 */
export async function askForPhone({ ask, log = () => {} } = {}) {
  if (typeof ask !== 'function') return '';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const answer = String((await ask(PHONE_PROMPT)) ?? '').trim();
    if (!answer) return '';
    const phone = normalizePhone(answer);
    if (isValidPhone(phone)) return phone;
    log(INVALID_PHONE_MESSAGE);
  }
  return '';
}
