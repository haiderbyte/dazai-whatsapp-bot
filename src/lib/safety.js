import { truncate } from './text.js';

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** ينظف النص من محارف التحكم ويحد الطول */
export function sanitizeText(input, maxLen = 3500) {
  let s = String(input ?? '').replace(CONTROL_CHARS, '');
  s = s.replace(/\r\n/g, '\n').trim();
  return truncate(s, maxLen);
}

/** لفحص الروابط: نطاقات شائعة + روابط مجموعات ودعوات */
const LINK_PATTERNS = [
  /\bhttps?:\/\//i,
  /\bwww\.[a-z0-9-]+/i,
  /\bwa\.me\/[a-z0-9+]+/i,
  /\bchat\.whatsapp\.com\/[a-z0-9]+/i,
  /\bt\.me\/[a-z0-9_]+/i,
  /\b(?:[a-z0-9-]{2,}\.)+(?:com|net|org|io|me|ly|link|xyz|app|dev|info|co|cc|shop|store|site|online|tk|ml|ga|cf|top|club|pro|live|tv)\b/i
];

export function containsLink(text) {
  const s = String(text ?? '');
  if (!s) return false;
  // لو فيه @mention بصيغة رقم@... لا نعتبره رابطًا
  const cleaned = s.replace(/\b\d{6,}@(?:s\.whatsapp\.net|lid|g\.us)\b/gi, ' ');
  return LINK_PATTERNS.some((re) => re.test(cleaned));
}

/** يمنع الطلبات إلى عناوين محلية/خاصة (SSRF) عند استخدام روابط من الإعدادات */
export function isSafeRemoteUrl(input) {
  try {
    const u = new URL(input);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
    if (host === '::1' || host.startsWith('[')) return false;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      const [a, b] = host.split('.').map(Number);
      if (a === 10 || a === 127 || a === 0) return false;
      if (a === 192 && b === 168) return false;
      if (a === 169 && b === 254) return false;
      if (a === 172 && b >= 16 && b <= 31) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** ذاكرة مؤقتة صغيرة LRU لآخر الرسائل (لكشف المحذوف ولإعادة الإرسال) */
export class LruCache {
  constructor(limit = 300) {
    this.limit = limit;
    this.map = new Map();
  }

  set(key, value) {
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.limit) {
      const oldest = this.map.keys().next().value;
      this.map.delete(oldest);
    }
  }

  get(key) {
    if (!this.map.has(key)) return undefined;
    const v = this.map.get(key);
    this.map.delete(key);
    this.map.set(key, v);
    return v;
  }

  delete(key) {
    this.map.delete(key);
  }

  get size() {
    return this.map.size;
  }
}

/** يقيّد حجم المخزن المؤقت للنص */
export function capBytes(buf, maxBytes) {
  if (!buf) return { buffer: null, tooBig: false };
  if (typeof buf.length === 'number' && buf.length > maxBytes) {
    return { buffer: null, tooBig: true };
  }
  return { buffer: buf, tooBig: false };
}

/** يستخرج نص الرسالة من أنواع محتوى واتساب الشائعة دون تنفيذ أي شيء */
export function extractMessageText(message) {
  if (!message) return '';
  if (typeof message.conversation === 'string') return message.conversation;
  if (message.extendedTextMessage?.text) return message.extendedTextMessage.text;
  if (message.imageMessage?.caption) return message.imageMessage.caption;
  if (message.videoMessage?.caption) return message.videoMessage.caption;
  if (message.documentMessage?.caption) return message.documentMessage.caption;
  if (message.buttonsResponseMessage?.selectedButtonId) return message.buttonsResponseMessage.selectedButtonId;
  if (message.listResponseMessage?.singleSelectReply?.selectedRowId) {
    return message.listResponseMessage.singleSelectReply.selectedRowId;
  }
  if (message.templateButtonReplyMessage?.selectedId) return message.templateButtonReplyMessage.selectedId;
  if (message.interactiveResponseMessage) {
    try {
      const p = JSON.parse(message.interactiveResponseMessage.nativeFlowResponseMessage?.paramsJson || '{}');
      if (typeof p.id === 'string') return p.id;
    } catch {
      // paramsJson غير صالح — نتجاهله
    }
  }
  return '';
}
