import { truncate } from './text.js';

const ID_RE = /^[\p{L}\p{N}_:.-]{1,64}$/u;

export function isValidButtonId(id) {
  return typeof id === 'string' && ID_RE.test(id);
}

function cleanId(id, fallback) {
  if (isValidButtonId(id)) return id;
  const s = String(id ?? '').replace(/[^\p{L}\p{N}_:.-]/gu, '').slice(0, 64);
  return isValidButtonId(s) ? s : fallback;
}

/**
 * يبني محتوى أزرار سريعة (replyButtons) متوافق مع Baileys 7.2.4+
 * يُرسل كـ interactiveMessage بنمط native flow — النمط الذي يعرضه واتساب ويب والجوال.
 */
export function buildButtonsContent({ title, body, footer, buttons = [] }) {
  const list = buttons
    .slice(0, 10)
    .filter((b) => b && b.text)
    .map((b, i) => ({
      id: cleanId(b.id, `btn_${i}`),
      text: truncate(String(b.text).trim(), 24)
    }));
  if (list.length === 0) throw new Error('الأزرار فارغة');
  const payload = {
    body: truncate(String(body || title || 'اختر'), 1024),
    buttons: list
  };
  if (title) payload.header = { title: truncate(String(title), 60) };
  if (footer) payload.footer = truncate(String(footer), 60);
  return { replyButtons: payload };
}

/** نفس الشيء لكن للقوائم (list) — تُستخدم عند وجود أكثر من 3 خيارات */
export function buildListContent({ title, body, footer, buttonText = 'القائمة', sections = [] }) {
  const secs = [];
  let total = 0;
  for (const sec of sections.slice(0, 10)) {
    if (!sec || !Array.isArray(sec.rows) || sec.rows.length === 0) continue;
    const rows = [];
    for (const row of sec.rows) {
      if (total >= 10) break;
      if (!row || !row.title) continue;
      rows.push({
        id: cleanId(row.id, `row_${total}`),
        title: truncate(String(row.title).trim(), 24),
        ...(row.description ? { description: truncate(String(row.description), 72) } : {})
      });
      total += 1;
    }
    if (rows.length) secs.push({ title: truncate(String(sec.title || 'خيارات'), 24), rows });
    if (total >= 10) break;
  }
  if (secs.length === 0) throw new Error('القائمة فارغة');
  const payload = {
    body: truncate(String(body || title || 'اختر'), 1024),
    buttonText: truncate(String(buttonText), 20),
    sections: secs
  };
  if (title) payload.title = truncate(String(title), 60);
  if (footer) payload.footer = truncate(String(footer), 60);
  return { list: payload };
}

/** بديل نصي لو رفض العميل أو فشل الإرسال التفاعلي */
export function buttonsToText({ title, body, footer, buttons = [] }) {
  const lines = [];
  if (title) lines.push(`*${title}*`);
  if (body && body !== title) lines.push(String(body));
  buttons.slice(0, 10).forEach((b, i) => lines.push(`${i + 1}) ${b.text}`));
  if (footer) lines.push(`_${footer}_`);
  return lines.join('\n');
}

export function listToText({ title, body, footer, sections = [] }) {
  const lines = [];
  if (title) lines.push(`*${title}*`);
  if (body && body !== title) lines.push(String(body));
  let i = 1;
  for (const sec of sections) {
    if (sec?.title) lines.push(`\n*${sec.title}*`);
    for (const row of sec?.rows || []) {
      lines.push(`${i}) ${row.title}${row.description ? ` — ${row.description}` : ''}`);
      i += 1;
    }
  }
  if (footer) lines.push(`\n_${footer}_`);
  return lines.join('\n');
}
