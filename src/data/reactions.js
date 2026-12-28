/**
 * ملف: src/data/reactions.js
 * الوظيفة (1.10.26): حفظ حالة التفاعل في data/reactions.json:
 *   enabled      → التفاعل التلقائي على رسائل الأوامر والقوائم (لكل الناس)
 *   ownerReactions → تفاعل البوت على كل رسالة يرسلها المالك (إيموجي متنوّعة)
 * بنفس نمط المخازن الأخرى (كتابة ذرّية عبر AtomicJsonStore).
 */
import path from 'node:path';
import { AtomicJsonStore } from '../lib/store.js';

export class ReactionsStore {
  constructor({ dataDir = path.join(process.cwd(), 'data') } = {}) {
    this.dataDir = dataDir;
    this.store = new AtomicJsonStore(path.join(dataDir, 'reactions.json'), { enabled: true, ownerReactions: true });
    this.store.data.enabled = this.store.data.enabled !== false;
    this.store.data.ownerReactions = this.store.data.ownerReactions !== false;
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

  /** تفاعل البوت على رسائل المالك (إيموجي متنوعة) */
  isOwnerReactionsEnabled() {
    return this.store.data.ownerReactions !== false;
  }

  setOwnerReactions(on) {
    this.store.data.ownerReactions = Boolean(on);
    this.store.markDirty();
    this.store.flush();
    return this.isOwnerReactionsEnabled();
  }
}

let shared = null;

/** مخزن واحد مشترك (يُهيّأ تلقائيًا على مجلد data) */
export function reactionsStore(dataDir) {
  if (!shared) shared = new ReactionsStore({ dataDir });
  return shared;
}

/** هل التفاعل التلقائي على الأوامر مفعّل؟ (الافتراضي: نعم) */
export function reactionsEnabled(dataDir) {
  try {
    return reactionsStore(dataDir).isEnabled();
  } catch {
    return true;
  }
}

/** تشغيل/إيقاف تفاعل الأوامر مع الحفظ */
export function setReactionsEnabled(on, dataDir) {
  return reactionsStore(dataDir).setEnabled(on);
}

/** هل تفاعل البوت على رسائل المالك مفعّل؟ */
export function ownerReactionsEnabled(dataDir) {
  try {
    return reactionsStore(dataDir).isOwnerReactionsEnabled();
  } catch {
    return true;
  }
}

/** تشغيل/إيقاف تفاعل البوت على رسائل المالك */
export function setOwnerReactions(on, dataDir) {
  return reactionsStore(dataDir).setOwnerReactions(on);
}
