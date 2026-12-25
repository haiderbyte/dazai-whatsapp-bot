/**
 * ملف: src/lib/buttons.js
 * الوظيفة: بناء أزرار واتساب التفاعلية (replyButtons) والقوائم (list) بحدود
 *         واتساب، مع بديل نصي مزخرف بنفس الرموز (✦ ┇ ❖ 〖〗) يُستخدم إذا
 *         رفض العميل الرسالة التفاعلية أو فشل إرسالها.
 */
import { truncate } from './text.js';
import { ORN, DIVIDER } from './frames.js';

const ID_RE = /^[\p{L}\p{N}_:.-]{1,64}$/u;

/** حدود واتساب للرسائل التفاعلية */
export const LIMITS = Object.freeze({
  buttonsMax: 10,
  buttonText: 24,
  rowsMax: 10,
  rowTitle: 24,
  rowDescription: 72,
  sectionTitle: 24,
  sectionsMax: 10,
  body: 1024,
  header: 60,
  footer: 60,
  listButtonText: 20
});

export function isValidButtonId(id) {
  return typeof id === 'string' && ID_RE.test(id);
}

function cleanId(id, fallback) {
  if (isValidButtonId(id)) return id;
  const s = String(id ?? '').replace(/[^\p{L}\p{N}_:.-]/gu, '').slice(0, 64);
  return isValidButtonId(s) ? s : fallback;
}

/** يزخرف عنوان الزر بشكل خفيف (بلا إيموجي مكرر) */
function decorateLabel(text, emoji) {
  const t = String(text ?? '').trim();
  return emoji ? `${emoji} ${t}` : t;
}

/**
 * يبني محتوى أزرار سريعة (replyButtons) متوافق مع Baileys 7.2.4+
 * يُرسل كـ interactiveMessage بنمط native flow — النمط الذي يعرضه واتساب ويب والجوال.
 */
export function buildButtonsContent({ title, body, footer, buttons = [] }) {
  const list = buttons
    .slice(0, LIMITS.buttonsMax)
    .filter((b) => b && (b.text || b.title))
    .map((b, i) => ({
      id: cleanId(b.id, `btn_${i}`),
      text: truncate(decorateLabel(b.text ?? b.title, b.emoji), LIMITS.buttonText)
    }));
  if (list.length === 0) throw new Error('الأزرار فارغة');
  const payload = {
    body: truncate(String(body || title || 'اختر'), LIMITS.body),
    buttons: list
  };
  if (title) payload.header = { title: truncate(String(title), LIMITS.header) };
  if (footer) payload.footer = truncate(String(footer), LIMITS.footer);
  return { replyButtons: payload };
}

/**
 * نفس الشيء لكن للقوائم (list) — تُستخدم عند وجود أكثر من 3 خيارات.
 * كل صف يقبل `hint` (نص يظهر في البديل النصي فقط، مثل «.كويز») ولا يُرسل لواتساب.
 */
export function buildListContent({ title, body, footer, buttonText = 'القائمة', sections = [] }) {
  const secs = [];
  let total = 0;
  for (const sec of sections.slice(0, LIMITS.sectionsMax)) {
    if (!sec || !Array.isArray(sec.rows) || sec.rows.length === 0) continue;
    const rows = [];
    for (const row of sec.rows) {
      if (total >= LIMITS.rowsMax) break;
      if (!row || !(row.title || row.text)) continue;
      const rowTitle = truncate(String(row.title ?? row.text).trim(), LIMITS.rowTitle);
      rows.push({
        id: cleanId(row.id, `row_${total}`),
        title: decorateLabel(rowTitle, row.emoji),
        ...(row.description ? { description: truncate(String(row.description), LIMITS.rowDescription) } : {})
      });
      total += 1;
    }
    if (rows.length) secs.push({ title: truncate(String(sec.title || 'خيارات'), LIMITS.sectionTitle), rows });
    if (total >= LIMITS.rowsMax) break;
  }
  if (secs.length === 0) throw new Error('القائمة فارغة');
  const payload = {
    body: truncate(String(body || title || 'اختر'), LIMITS.body),
    buttonText: truncate(String(buttonText), LIMITS.listButtonText),
    sections: secs
  };
  if (title) payload.title = truncate(String(title), LIMITS.header);
  if (footer) payload.footer = truncate(String(footer), LIMITS.footer);
  return { list: payload };
}

/**
 * رسالة تفاعلية واحدة: صورة (أو عنوان) + نص + أزرار سريعة (quick_reply).
 * تُرسل كـ interactiveMessage — الصورة والنص والأزرار في رسالة واحدة.
 */
export function buildInteractiveButtonsContent({ image, imageUrl, title, body, footer, buttons = [] }) {
  const list = buttons
    .slice(0, LIMITS.buttonsMax)
    .filter((b) => b && (b.text || b.title))
    .map((b, i) => ({
      type: 'quick_reply',
      id: cleanId(b.id, `btn_${i}`),
      text: truncate(decorateLabel(b.text ?? b.title, b.emoji), LIMITS.buttonText)
    }));
  if (list.length === 0) throw new Error('الأزرار فارغة');
  const interactive = {
    body: truncate(String(body || title || 'اختر'), LIMITS.body),
    nativeFlow: { buttons: list }
  };
  if (image) interactive.header = { image };
  else if (imageUrl) interactive.header = { image: { url: imageUrl } };
  else if (title) interactive.header = { title: truncate(String(title), LIMITS.header) };
  if (footer) interactive.footer = truncate(String(footer), LIMITS.footer);
  return { interactive };
}

/** بديل نصي لو رفض العميل أو فشل الإرسال التفاعلي (بأزرار) */
export function buttonsToText({ title, body, footer, buttons = [] }) {
  const lines = [];
  if (title) lines.push(`${ORN.diamond} ${ORN.open} ${title} ${ORN.close}`);
  if (body && body !== title) lines.push(String(body));
  const list = buttons.slice(0, LIMITS.buttonsMax).filter((b) => b && b.text);
  if (list.length) lines.push(DIVIDER);
  list.forEach((b, i) => lines.push(`${ORN.pipe} ${i + 1}) ${decorateLabel(b.text, b.emoji)}`));
  if (footer) lines.push(`${ORN.pipe} ${footer}`);
  return lines.join('\n');
}

/** بديل نصي للقوائم: نفس الأقسام والصفوف بزخرفة ✦ ➪ مع تلميح الأمر */
export function listToText({ title, body, footer, sections = [] }) {
  const lines = [];
  if (title) lines.push(`${ORN.diamond} ${ORN.open} ${title} ${ORN.close}`);
  if (body && body !== title) lines.push(String(body));
  let i = 1;
  for (const sec of sections) {
    if (sec?.title) lines.push(`\n${ORN.topLeft}${ORN.line} ${ORN.diamond} ${ORN.open} ${sec.title} ${ORN.close} ${ORN.diamond}`);
    for (const row of sec?.rows || []) {
      const rowTitle = row.title ?? row.text ?? '';
      lines.push(`${ORN.bar} ${ORN.star} ${i}) ${rowTitle}${row.hint ? ` ${ORN.diamond} ${row.hint}` : ''}`);
      if (row.description) lines.push(`${ORN.bar}  ${ORN.arrow} ${row.description}`);
      i += 1;
    }
  }
  if (footer) lines.push(`\n${ORN.pipe} ${footer}`);
  return lines.join('\n');
}
