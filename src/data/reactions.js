/**
 * ملف: src/data/reactions.js
 * الوظيفة (1.10.26): حفظ حالة «تفاعل الأوامر» (يشتغل/متوقف) في data/reactions.json
 * بنفس نمط المخازن الأخرى (كتابة ذرّية عبر AtomicJsonStore).
 */
import path from 'node:path';
import { AtomicJsonStore } from '../lib/store.js';

export class ReactionsStore {
  constructor({ dataDir = path.join(process.cwd(), 'data') } = {}) {
    this.dataDir = dataDir;
    this.store = new AtomicJsonStore(path.join(dataDir, 'reactions.json'), { enabled: true });
    this.store.data.enabled = this.store.data.enabled !== false;
  }

  isEnabled() {
    return this.store.data.enabled !== false;
  }

  setEnabled(on) {
    this.store.data.enabled = Boolean(on);
    this.store.markDirty();
    this.store.flush();
    return this.isEnabled();
  }

  toggle() {
    return this.setEnabled(!this.isEnabled());
  }
}

let shared = null;

/** مخزن واحد مشترك (يُهيّأ تلقائيًا على مجلد data) */
export function reactionsStore(dataDir) {
  if (!shared) shared = new ReactionsStore({ dataDir });
  return shared;
}

/** هل تفاعل الأوامر مفعّل؟ (الافتراضي: نعم) */
export function reactionsEnabled(dataDir) {
  try {
    return reactionsStore(dataDir).isEnabled();
  } catch {
    return true;
  }
}

/** تشغيل/إيقاف التفاعل مع الحفظ */
export function setReactionsEnabled(on, dataDir) {
  return reactionsStore(dataDir).setEnabled(on);
}
