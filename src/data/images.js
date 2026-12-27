/**
 * ملف: src/data/images.js
 * الوظيفة: مخزن الصور والفيديوهات المحفوظة: الفهرس في data/saved-images.json
 *         والملفات نفسها في data/saved-images/ (تبقى بعد إعادة التشغيل).
 *         يحفظ صورة/فيديو باسم، ويرجعها بالاسم، ويعرض القائمة، ويحذف،
 *         مع حد للحجم والعدد وحفظ تلقائي لصور «العرض مرة واحدة» عند تفعيله.
 */

import fs from 'node:fs';
import path from 'node:path';
import { AtomicJsonStore } from '../lib/store.js';
import { normalizeArabic } from '../lib/text.js';

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_IMAGE_COUNT = 60;
/** أقصى عدد من صور الحفظ التلقائي (العرض مرة واحدة) حتى لا تملأ المخزن */
export const MAX_AUTO_IMAGES = 24;

/** يوحّد اسم الصورة للبحث والتخزين (بلا رموز تسمح بالخروج من المجلد) */
export function imageKey(name) {
  return normalizeArabic(String(name ?? ''))
    .replace(/\s+/g, '_')
    .replace(/[^\p{L}\p{N}_-]/gu, '')
    .slice(0, 40);
}

const MIME_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/3gpp': '3gp',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3'
};

export function imageExtension(mimetype) {
  return MIME_EXT[String(mimetype || '').toLowerCase()] || 'bin';
}

/** مخزن الصور المحفوظة */
export class ImageStore {
  constructor({ dataDir }) {
    this.dir = path.join(dataDir, 'saved-images');
    this.store = new AtomicJsonStore(path.join(dataDir, 'saved-images.json'), { images: {} });
    if (!this.store.data.images || typeof this.store.data.images !== 'object') {
      this.store.data.images = {};
    }
  }

  _filePath(rec) {
    return path.join(this.dir, path.basename(String(rec.file || '')));
  }

  _removeFile(rec) {
    if (!rec?.file) return;
    try {
      fs.unlinkSync(this._filePath(rec));
    } catch {
      // الملف غير موجود — نتجاهل
    }
  }

  /** أقدم الصور التلقائية (العرض مرة واحدة) لحذفها عند امتلاء سعة الحفظ التلقائي */
  _oldestAuto(images) {
    return Object.entries(images)
      .filter(([, rec]) => rec?.auto)
      .sort((a, b) => Number(a[1].at || 0) - Number(b[1].at || 0))
      .map(([key]) => key);
  }

  /**
   * يحفظ صورة/فيديو باسم معيّن.
   * @param {string} name الاسم كما كتبه المستخدم
   * @param {Buffer} buffer البيانات
   * @param {{ mimetype?: string, savedBy?: string, auto?: boolean, now?: number }} [opts]
   */
  save(name, buffer, { mimetype = 'image/jpeg', savedBy = '', auto = false, now = Date.now() } = {}) {
    const key = imageKey(name);
    if (!key) return { ok: false, error: 'اكتب اسمًا للصورة' };
    if (!buffer || typeof buffer.length !== 'number' || buffer.length === 0) {
      return { ok: false, error: 'لا توجد بيانات صورة' };
    }
    if (buffer.length > MAX_IMAGE_BYTES) {
      return { ok: false, error: `حجم الملف كبير (الحد ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} ميجابايت)` };
    }
    const images = this.store.data.images;
    const existing = images[key];
    if (!existing && Object.keys(images).length >= MAX_IMAGE_COUNT) {
      if (!auto) return { ok: false, error: `امتلأ مخزن الصور (الحد ${MAX_IMAGE_COUNT})` };
      // للحفظ التلقائي: احذف أقدم صفحة تلقائية لإفساح مكان
      const oldest = this._oldestAuto(images)[0];
      if (!oldest) return { ok: false, error: 'امتلأ مخزن الصور' };
      this._removeFile(images[oldest]);
      delete images[oldest];
    }
    if (auto) {
      const autos = this._oldestAuto(images);
      while (autos.length >= MAX_AUTO_IMAGES) {
        const victim = autos.shift();
        this._removeFile(images[victim]);
        delete images[victim];
      }
    }

    try {
      fs.mkdirSync(this.dir, { recursive: true });
    } catch {
      return { ok: false, error: 'تعذّر تجهيز مجلد الصور' };
    }
    const file = `${key}.${imageExtension(mimetype)}`;
    const target = path.join(this.dir, file);
    if (existing?.file && existing.file !== file) this._removeFile(existing);
    try {
      fs.writeFileSync(target, buffer, { mode: 0o600 });
    } catch {
      return { ok: false, error: 'تعذّر حفظ الملف على القرص' };
    }
    images[key] = {
      name: String(name).trim().slice(0, 60),
      file,
      mimetype,
      size: buffer.length,
      auto: Boolean(auto),
      savedBy,
      at: existing?.at || now,
      updatedAt: now
    };
    this.store.markDirty();
    return { ok: true, key, size: buffer.length };
  }

  /** يجلب صورة محفوظة بالاسم (Buffer) أو null */
  get(name) {
    const key = imageKey(name);
    const rec = this.store.data.images[key];
    if (!rec?.file) return null;
    try {
      const buffer = fs.readFileSync(this._filePath(rec));
      return {
        key,
        name: rec.name,
        buffer,
        mimetype: rec.mimetype || 'image/jpeg',
        size: buffer.length,
        auto: Boolean(rec.auto)
      };
    } catch {
      return null;
    }
  }

  /** قائمة الصور المحفوظة (الأحدث أولًا) */
  list() {
    return Object.entries(this.store.data.images)
      .map(([key, rec]) => ({
        key,
        name: rec.name,
        mimetype: rec.mimetype || 'image/jpeg',
        size: rec.size || 0,
        auto: Boolean(rec.auto),
        at: rec.at || 0
      }))
      .sort((a, b) => Number(b.at || 0) - Number(a.at || 0));
  }

  /**
   * يحذف الصور التلقائية (العرض مرة واحدة) الأقدم من المدة المحددة
   * ويحرر مساحتها — صور المستخدم المحفوظة يدويًا لا تُمسّ.
   * @returns {{ files: number, bytes: number }}
   */
  removeAutoOlderThan(ageMs, now = Date.now()) {
    const cutoff = now - Math.max(0, Number(ageMs) || 0);
    let files = 0;
    let bytes = 0;
    const images = this.store.data.images;
    for (const [key, rec] of Object.entries(images)) {
      if (!rec?.auto) continue;
      const when = Number(rec.updatedAt || rec.at || 0);
      if (when && when > cutoff) continue;
      try {
        const st = fs.statSync(this._filePath(rec));
        bytes += Number(st.size) || 0;
      } catch {
        // الملف غير موجود — نكمل حذف السجل
      }
      this._removeFile(rec);
      delete images[key];
      files += 1;
    }
    if (files) this.store.markDirty();
    return { files, bytes };
  }

  /** يحذف صورة بالاسم */
  remove(name) {
    const key = imageKey(name);
    const rec = this.store.data.images[key];
    if (!rec) return false;
    this._removeFile(rec);
    delete this.store.data.images[key];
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
