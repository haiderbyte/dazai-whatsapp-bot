import fs from 'node:fs';
import path from 'node:path';

/**
 * مخزن JSON بسيط بكتابة ذرّية (tmp + rename) وصلاحيات 0600.
 * مصمم لبيانات صغيرة (اقتصاد، إعدادات مجموعات).
 */
export class AtomicJsonStore {
  constructor(filePath, defaults = {}, { saveDelayMs = 250 } = {}) {
    this.filePath = filePath;
    this.defaults = defaults;
    this.data = structuredClone(defaults);
    this.saveDelayMs = saveDelayMs;
    this._timer = null;
    this._dirty = false;
    this._load();
  }

  _load() {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        this.data = { ...structuredClone(this.defaults), ...parsed };
        // دمج عميق للمستوى الأول كافٍ لحقولنا
        for (const [k, v] of Object.entries(this.defaults)) {
          if (v && typeof v === 'object' && !Array.isArray(v) && parsed[k] && typeof parsed[k] === 'object') {
            this.data[k] = { ...v, ...parsed[k] };
          }
        }
      }
    } catch {
      // ملف تالف: نبدأ من الافتراضي ونترك النسخة القديمة كما هي
      try {
        fs.renameSync(this.filePath, `${this.filePath}.corrupt-${Date.now()}`);
      } catch {
        // تجاهل
      }
      this.data = structuredClone(this.defaults);
    }
  }

  markDirty() {
    this._dirty = true;
    if (this._timer) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      this.flush();
    }, this.saveDelayMs);
    if (typeof this._timer.unref === 'function') this._timer.unref();
  }

  flush() {
    if (!this._dirty) return;
    this._dirty = false;
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
      fs.renameSync(tmp, this.filePath);
    } catch {
      // نحاول في المرة القادمة
      this._dirty = true;
    }
  }

  close() {
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    this.flush();
  }
}
