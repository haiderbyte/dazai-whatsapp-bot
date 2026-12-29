/**
 * ملف: src/data/extras.js
 * الوظيفة: مخزن مزايا إضافية بسيطة تُحفظ على القرص (data/extras.json):
 *         أوضاع الغياب «.غائب» / «.راجع» لكل عضو (سبب الغياب ووقت بدايته).
 */
import path from 'node:path';
import { AtomicJsonStore } from '../lib/store.js';
import { jidUser } from '../lib/text.js';

/** مفتاح موحّد للعضو: الجزء الرقمي من المعرّف (بدون @…) */
export function extraUserKey(jid) {
  return jidUser(jid) || String(jid || '').trim();
}

export class ExtraStore {
  constructor({ dataDir }) {
    this.store = new AtomicJsonStore(path.join(dataDir, 'extras.json'), { absent: {} });
  }

  /** يضع العضو في وضع الغياب مع سبب ووقت */
  setAbsent(jid, reason, now = Date.now()) {
    const key = extraUserKey(jid);
    if (!key) return null;
    this.store.data.absent[key] = {
      reason: String(reason || 'مشغول').trim().slice(0, 200) || 'مشغول',
      since: now
    };
    this.store.markDirty();
    return this.getAbsent(jid);
  }

  /** يلغي غياب العضو، ويرجع true إن كان غائبًا */
  clearAbsent(jid) {
    const key = extraUserKey(jid);
    if (!key) return false;
    if (Object.prototype.hasOwnProperty.call(this.store.data.absent, key)) {
      delete this.store.data.absent[key];
      this.store.markDirty();
      return true;
    }
    return false;
  }

  getAbsent(jid) {
    const key = extraUserKey(jid);
    return this.store.data.absent[key] || null;
  }

  /** يبحث عن أول غائب مطابق ضمن قائمة معرّفات (إشارات/اقتباس) */
  findAbsent(ids = []) {
    for (const id of ids || []) {
      const key = extraUserKey(id);
      if (!key) continue;
      const hit = this.store.data.absent[key];
      if (hit) return { key, ...hit };
    }
    return null;
  }

  all() {
    return this.store.data.absent || {};
  }

  flush() {
    this.store.flush();
  }

  close() {
    this.store.close();
  }
}
