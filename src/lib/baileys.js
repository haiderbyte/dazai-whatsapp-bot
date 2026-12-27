import * as B from 'baileys';

// حزمة baileys تُشحن CommonJS؛ نتعامل مع احتمالين: تصدير مسمّى أو default كائن.
const root = B.default && typeof B.default === 'object' && !('makeWASocket' in B) ? B.default : B;

export function baileysExport(name) {
  return B[name] ?? root?.[name];
}

export const makeWASocket = baileysExport('default') && typeof baileysExport('default') === 'function'
  ? baileysExport('default')
  : baileysExport('makeWASocket');

export const useSqliteAuthState = baileysExport('useSqliteAuthState');
export const useMultiFileAuthState = baileysExport('useMultiFileAuthState');
export const makeCacheableSignalKeyStore = baileysExport('makeCacheableSignalKeyStore');
export const DisconnectReason = baileysExport('DisconnectReason') || {};
export const fetchLatestBaileysVersion = baileysExport('fetchLatestBaileysVersion');
export const fetchLatestWaWebVersion = baileysExport('fetchLatestWaWebVersion');
export const getContentType = baileysExport('getContentType');
export const downloadMediaMessage = baileysExport('downloadMediaMessage');
export const downloadContentFromMessage = baileysExport('downloadContentFromMessage');
// 1.10.14: يفكّ أغلفة ephemeralMessage/viewOnceMessage/V2/V2Extension… كما يفعل Baileys
// (مُصدَّرة من baileys 7.3.0 عبر lib/Utils/messages.js؛ نتعامل مع غيابها بأمان)
export const normalizeMessageContent = baileysExport('normalizeMessageContent');
export const getInteractiveResponse = baileysExport('getInteractiveResponse');
// 1.10.15: بناء رسائل واتساب كاملة (للأزرار cta_copy/cta_url والمنشن المخفي)
export const generateWAMessageFromContent = baileysExport('generateWAMessageFromContent');
