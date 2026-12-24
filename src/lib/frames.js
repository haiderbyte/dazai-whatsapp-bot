/**
 * ملف: src/lib/frames.js
 * الوظيفة: إطارات وزخارف الرسائل العربية الفخمة (على طريقة بوتات المجموعات)
 *         وهوية المطوّر «محمد • haiderbyte» التي تظهر في كل مكان.
 *
 * كل الردود في البوت تُبنى عبر هذه الدوال حتى يكون الشكل موحّدًا:
 *   ╭༺═━━━⌬〔 ✦ العنوان ✦ 〕⌬━━━═༻╮
 *   ┃ • سطر أول
 *   ┃ • سطر ثاني
 *   ╰༺═━━━⌬〔 محمد • haiderbyte 〕⌬━━━═༻╯
 */

/** هوية مطوّر البوت — تظهر في الإطارات والمساعدة وأمر «.المطور» */
export const DEVELOPER = Object.freeze({
  name: 'محمد',
  handle: 'haiderbyte',
  github: 'https://github.com/haiderbyte',
  repo: 'https://github.com/haiderbyte/dazai-whatsapp-bot',
  role: 'المطوّر'
});

/** سطر الهوية القصير المستخدم في أسفل الإطارات */
export const BRAND = `${DEVELOPER.name} • ${DEVELOPER.handle}`;

/**
 * يرسم إطارًا مزخرفًا حول عنوان وقائمة أسطر.
 * @param {string} title عنوان الإطار (يظهر في الأعلى)
 * @param {string[]|string} lines أسطر المحتوى (تُعرض كل واحدة بعد ┃)
 * @param {{ footer?: string|null, raw?: boolean }} [opts]
 *        footer: نص مخصص لأسفل الإطار (null لإخفائه)، raw: أضف الأسطر بدون بادئة ┃
 * @returns {string}
 */
export function frame(title, lines = [], opts = {}) {
  const safeTitle = String(title ?? '').trim();
  const list = (Array.isArray(lines) ? lines : [lines])
    .flatMap((l) => String(l ?? '').split('\n'))
    .filter((l) => l.trim().length > 0);

  const top = safeTitle
    ? `╭༺═━━━⌬〔 ✦ ${safeTitle} ✦ 〕⌬━━━═༻╮`
    : '╭༺═━━━⌬〔 ✦ 〕⌬━━━═༻╮';

  const body = list.map((line) => (opts.raw ? line : `┃ ${line}`));

  const footerText = opts.footer === null ? null : String(opts.footer ?? BRAND);
  const bottom = footerText
    ? `╰༺═━━━⌬〔 ↗ ${footerText} ↙ 〕⌬━━━═༻╯`
    : '╰༺═━━━⌬〔 ✦ 〕⌬━━━═༻╯';

  return [top, ...body, bottom].join('\n');
}

/** إطار نجاح سريع (✅) */
export function okFrame(text, title = 'تم') {
  return frame(`✅ ${title}`, [text]);
}

/** إطار خطأ سريع (⚠️) */
export function errFrame(text, title = 'تنبيه') {
  return frame(`⚠️ ${title}`, [text]);
}

/** يحوّل مصفوفة عناصر إلى أسطر نقطية «• عنصر» */
export function bullets(items) {
  return (items || []).filter(Boolean).map((x) => `• ${x}`);
}

/** يحوّل زوج مفتاح/قيمة إلى سطر «• المفتاح: القيمة» */
export function kv(key, value) {
  return `• ${key}: ${value}`;
}

/** فاصل أفقي مزخرف يُستخدم داخل الرسائل الطويلة */
export const DIVIDER = '┊ ⋆ ─────────────────── ⋆ ┊';

/** شريط عنوان صغير للأقسام داخل الرسالة */
export function sectionBar(title) {
  return `┗━〔 ${String(title ?? '').trim()} 〕━┛`;
}

/** ترويسة قصيرة للقوائم (تُستخدم فوق نص القائمة) */
export function header(title, subtitle) {
  const t = String(title ?? '').trim();
  const s = subtitle ? `\n${String(subtitle).trim()}` : '';
  return `*༺═━━━⌬〔 ${t} 〕⌬━━━═༻*${s}`;
}
