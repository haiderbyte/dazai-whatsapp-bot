/**
 * ملف: src/lib/frames.js
 * الوظيفة: لغة الزخرفة الموحّدة لكل ردود البوت: إطارات بأقواس ╭─╮│╰─╯،
 *         رموز ✦ ❖ 〖〗 ┇ ≡، فواصل مزخرفة، ورأس DAZAI ASSISTANT.
 *
 * قاعدة الشكل (مهمة): لا يتكرر اسم المطوّر في تذييل الردود العادية.
 * اسم المطوّر «محمد • haiderbyte» يظهر فقط في:
 *   - قائمة الأوامر الكاملة (.الأوامر / .قائمة) في سطرها الأخير
 *   - أمر المساعدة (.مساعدة)
 *   - أمر المطوّر (.المطور)
 *
 * كل الردود تُبنى عبر هذه الدوال حتى يكون الشكل واحدًا في كل الأوامر:
 *   ╭──❖ 〖 عنوان الرد 〗 ❖──╮
 *   ┃ ✦ سطر أول
 *   ┃ ✦ سطر ثاني
 *   ╰──❖──╯
 */

/** هوية مطوّر البوت — تظهر في قائمة الأوامر والمساعدة وأمر «.المطور» */
export const DEVELOPER = Object.freeze({
  name: 'محمد',
  handle: 'haiderbyte',
  github: 'https://github.com/haiderbyte',
  repo: 'https://github.com/haiderbyte/dazai-whatsapp-bot',
  role: 'المطوّر'
});

/** سطر الهوية القصير (لا يُلحق بكل رد — فقط في المواضع المذكورة أعلى الملف) */
export const BRAND = `${DEVELOPER.name} • ${DEVELOPER.handle}`;

/** مجموعة الرموز المستخدمة في كل الزخارف (مصدر واحد للتغيير) */
export const ORN = Object.freeze({
  topLeft: '╭',
  topRight: '╮',
  bottomLeft: '╰',
  bottomRight: '╯',
  line: '─',
  heavy: '━',
  bar: '┃',
  dot: '•',
  star: '✦',
  diamond: '❖',
  open: '〖',
  close: '〗',
  pipe: '┇',
  triple: '≡',
  arrow: '➪'
});

/**
 * يرسم إطارًا مزخرفًا حول عنوان وأسطر.
 * افتراضيًا لا يوجد تذييل (لا اسم مطوّر في كل رد)؛ مرّر footer لإظهاره.
 * @param {string} title عنوان الإطار
 * @param {string[]|string} lines أسطر المحتوى (كل سطر يبدأ بـ ┃)
 * @param {{ footer?: string|null, raw?: boolean, bullet?: string }} [opts]
 *        footer: نص التذييل، raw: بلا بادئة ┃، bullet: بادئة بديلة عن ┃
 * @returns {string}
 */
export function frame(title, lines = [], opts = {}) {
  const safeTitle = String(title ?? '').trim();
  const list = (Array.isArray(lines) ? lines : [lines])
    .flatMap((l) => String(l ?? '').split('\n'))
    .filter((l) => l.trim().length > 0);

  const top = safeTitle
    ? `${ORN.topLeft}${ORN.line.repeat(2)}${ORN.diamond} ${ORN.open} ${safeTitle} ${ORN.close} ${ORN.diamond}${ORN.line.repeat(2)}${ORN.topRight}`
    : `${ORN.topLeft}${ORN.line.repeat(2)}${ORN.diamond}${ORN.line.repeat(2)}${ORN.topRight}`;

  const prefix = opts.bullet ?? `${ORN.bar} `;
  const body = list.map((line) => (opts.raw ? line : `${prefix}${line}`));

  const footerText = opts.footer === undefined || opts.footer === null ? null : String(opts.footer).trim();
  const bottom = footerText
    ? `${ORN.bottomLeft}${ORN.line.repeat(2)}${ORN.diamond} ${ORN.open} ${footerText} ${ORN.close} ${ORN.diamond}${ORN.line.repeat(2)}${ORN.bottomRight}`
    : `${ORN.bottomLeft}${ORN.line.repeat(2)}${ORN.diamond}${ORN.line.repeat(2)}${ORN.bottomRight}`;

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

/** إطار معلومة/انتباه خفيف (🔔) */
export function infoFrame(text, title = 'معلومة') {
  return frame(`🔔 ${title}`, [text]);
}

/** يحوّل مصفوفة عناصر إلى أسطر نقطية «✦ عنصر» */
export function bullets(items) {
  return (items || []).filter(Boolean).map((x) => `${ORN.star} ${x}`);
}

/** يحوّل زوج مفتاح/قيمة إلى سطر «✦ المفتاح: القيمة» */
export function kv(key, value) {
  return `${ORN.star} ${key}: ${value}`;
}

/** فاصل أفقي مزخرف يُستخدم داخل الرسائل الطويلة */
export const DIVIDER = `${ORN.line.repeat(12)} ${ORN.diamond} ${ORN.line.repeat(12)}`;

/** فاصل قصير بين أجزاء الرد الطويل عندما يُقسَّم إلى أكثر من رسالة */
export const SEPARATOR = `${ORN.triple} ${ORN.line.repeat(5)} ${ORN.star} ${ORN.diamond} ${ORN.star} ${ORN.line.repeat(5)} ${ORN.triple}`;

/** عنوان قسم داخل الرسالة (سطر افتتاحي) */
export function sectionBar(title) {
  const t = String(title ?? '').trim();
  return `${ORN.topLeft}${ORN.line} ${ORN.diamond} ${ORN.open} ${t} ${ORN.close} ${ORN.diamond}`;
}

/** سطر إغلاق قسم داخل الرسالة */
export function sectionEnd(label = '') {
  const t = String(label ?? '').trim();
  return t
    ? `${ORN.bottomLeft}${ORN.line} ${ORN.diamond} ${ORN.open} ${t} ${ORN.close} ${ORN.diamond}`
    : `${ORN.bottomLeft}${ORN.line} ${ORN.diamond}`;
}

/**
 * يبني قسمًا كاملًا (سطر عنوان + أسطر + سطر إغلاق) جاهزًا للصق داخل رسالة.
 * @param {string} title عنوان القسم
 * @param {string[]|string} lines أسطر القسم
 * @param {{ emoji?: string, footer?: string }} [opts]
 */
export function section(title, lines = [], opts = {}) {
  const t = opts.emoji ? `${opts.emoji} ${String(title ?? '').trim()}` : String(title ?? '').trim();
  const list = (Array.isArray(lines) ? lines : [lines])
    .flatMap((l) => String(l ?? '').split('\n'))
    .filter((l) => l.trim().length > 0);
  return [sectionBar(t), ...list.map((l) => `${ORN.bar} ${l}`), sectionEnd(opts.footer)].join('\n');
}

/** ترويسة قصيرة للقوائم (نص عريض بلا إطار) */
export function header(title, subtitle) {
  const t = String(title ?? '').trim();
  const s = subtitle ? `\n${String(subtitle).trim()}` : '';
  return `*${ORN.topLeft}${ORN.line.repeat(2)}${ORN.star} ${ORN.diamond} ${ORN.open} ${t} ${ORN.close} ${ORN.diamond} ${ORN.star}${ORN.line.repeat(2)}${ORN.topRight}*${s}`;
}

/**
 * رأس «DAZAI ASSISTANT» الكامل (يُستخدم في قائمة الأوامر وكشف الترحيب).
 * @param {string} botName اسم البوت
 * @param {string[]} infoLines أسطر المعلومات (التوقيت، عدد الأوامر…)
 */
export function banner(botName, infoLines = []) {
  const name = String(botName || 'دزاري').trim();
  const top = `${ORN.topLeft}${ORN.heavy.repeat(2)}${ORN.bar} 👑 ${ORN.star} *DAZAI ASSISTANT* ${ORN.star}`;
  const body = infoLines
    .flatMap((l) => String(l ?? '').split('\n'))
    .filter((l) => l.trim().length > 0)
    .map((l) => `${ORN.bar} ${l}`);
  const bottom = `${ORN.bottomLeft}${ORN.heavy.repeat(2)}${ORN.diamond} ${ORN.open} ${name} ${ORN.close} ${ORN.diamond}`;
  return [top, `${ORN.bar}`, `┃ 👋 أهلاً بك في ${name}`, ...body, bottom];
}

/**
 * يقسّم نصًا طويلًا إلى رسائل لا تتجاوز حدًّا معينًا، بفواصل مزخرفة.
 * يحاول القطع عند نهاية سطر، ثم عند مسافة، ولا يقطع كلمة إن أمكن.
 * @param {string} text
 * @param {number} [maxLen]
 * @returns {string[]}
 */
export function chunkText(text, maxLen = 3000) {
  const raw = String(text ?? '');
  const limit = Math.max(200, Number(maxLen) || 3000);
  if (raw.length <= limit) return raw ? [raw] : [];
  const lines = raw.split('\n');
  const chunks = [];
  let cur = '';
  const push = () => {
    if (cur.trim()) chunks.push(cur.trimEnd());
    cur = '';
  };
  for (const line of lines) {
    const candidate = cur ? `${cur}\n${line}` : line;
    if (candidate.length <= limit) {
      cur = candidate;
      continue;
    }
    if (cur) push();
    if (line.length <= limit) {
      cur = line;
      continue;
    }
    // سطر أطول من الحد: نقطعه عند آخر مسافة قبل الحد
    let rest = line;
    while (rest.length > limit) {
      const slice = rest.slice(0, limit);
      const cut = slice.lastIndexOf(' ');
      const at = cut > limit * 0.5 ? cut : limit;
      chunks.push(rest.slice(0, at).trimEnd());
      rest = rest.slice(at).trimStart();
    }
    cur = rest;
  }
  push();
  if (chunks.length <= 1) return chunks;
  return chunks.map((c, i) => (i === 0 ? c : `${SEPARATOR}\n${c}`));
}
