/**
 * ملف: src/data/stickers.js
 * الوظيفة: مخزن ملصقات محفوظة (data/stickers.json) — يحفظ الملصق كـ base64
 *         مع اسم ووصف، بحد أقصى للحجم والعدد. يُستخدم في أوامر الملصقات.
 */

import path from 'node:path';
import { AtomicJsonStore } from '../lib/store.js';
import { normalizeArabic } from '../lib/text.js';

export const MAX_STICKER_BYTES = 900 * 1024;
export const MAX_STICKER_COUNT = 80;

/** يوحّد اسم الملصق للبحث */
export function stickerKey(name) {
  return normalizeArabic(String(name ?? '')).replace(/\s+/g, '_').slice(0, 40);
}

/** مخزن الملصقات: حفظ/جلب/حذف/قائمة */
export class StickerStore {
  constructor({ dataDir }) {
    this.store = new AtomicJsonStore(path.join(dataDir, 'stickers.json'), { stickers: {} });
    if (!this.store.data.stickers || typeof this.store.data.stickers !== 'object') {
      this.store.data.stickers = {};
    }
  }

  /** يحفظ ملصقًا (Buffer) باسم معيّن — يرجع خطأ إن كان كبيرًا أو القائمة ممتلئة */
  save(name, buffer, { savedBy = '', mimetype = 'image/webp', now = Date.now() } = {}) {
    const key = stickerKey(name);
    if (!key) return { ok: false, error: 'اكتب اسمًا للملصق' };
    if (!buffer || typeof buffer.length !== 'number' || buffer.length === 0) {
      return { ok: false, error: 'لا توجد بيانات ملصق' };
    }
    if (buffer.length > MAX_STICKER_BYTES) {
      return { ok: false, error: 'حجم الملصق كبير (الحد 900 كيلوبايت)' };
    }
    const stickers = this.store.data.stickers;
    const existing = stickers[key];
    if (!existing && Object.keys(stickers).length >= MAX_STICKER_COUNT) {
      return { ok: false, error: `امتلأ مخزن الملصقات (الحد ${MAX_STICKER_COUNT})` };
    }
    stickers[key] = {
      name: String(name).trim().slice(0, 60),
      savedBy,
      mimetype,
      at: existing?.at || now,
      updatedAt: now,
      size: buffer.length,
      data: buffer.toString('base64')
    };
    this.store.markDirty();
    return { ok: true, key };
  }

  /** يجلب ملصقًا كـ Buffer أو null */
  get(name) {
    const key = stickerKey(name);
    const rec = this.store.data.stickers[key];
    if (!rec || typeof rec.data !== 'string') return null;
    try {
      return {
        name: rec.name,
        buffer: Buffer.from(rec.data, 'base64'),
        mimetype: rec.mimetype || 'image/webp'
      };
    } catch {
      return null;
    }
  }

  /** قائمة أسماء الملصقات المحفوظة */
  list() {
    return Object.values(this.store.data.stickers).map((s) => ({
      key: stickerKey(s.name),
      name: s.name,
      size: s.size,
      at: s.at
    }));
  }

  /** يحذف ملصقًا بالاسم */
  remove(name) {
    const key = stickerKey(name);
    if (!this.store.data.stickers[key]) return false;
    delete this.store.data.stickers[key];
    this.store.markDirty();
    return true;
  }

  flush() {
    this.store.flush();
  }

  close() {
    this.store.close();
  }
}
