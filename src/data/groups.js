import path from 'node:path';
import { AtomicJsonStore } from '../lib/store.js';

const FIELDS = [
  'welcome',
  'welcomeText',
  'goodbye',
  'goodbyeText',
  'antilink',
  'antilinkAction',
  'warnsToKick',
  'revealDeleted',
  'muted',
  // 1.12.0: إعدادات المجموعة الجديدة (قواعد، تحقق، مضاد غزو، بطيء، كبير، توجيه، ردود، ملاحظات، ملخص)
  'rules',
  'captcha',
  'antiRaid',
  'slowmode',
  'antiCaps',
  'antiForward',
  'autoReplies',
  'notes',
  'dailyDigest'
];

/** افتراضيات الحقول الجديدة حتى لو لم تكن في ملف الإعدادات */
const EXTRA_DEFAULTS = {
  rules: '',
  captcha: false,
  antiRaid: false,
  slowmode: 0,
  antiCaps: false,
  antiForward: false,
  autoReplies: {},
  notes: {},
  dailyDigest: false
};

/** إعدادات كل مجموعة (ترحيب، مكافحة روابط، كشف المحذوف، وإضافات 1.12.0) */
export class GroupSettingsStore {
  constructor({ dataDir, config }) {
    this.defaults = { ...EXTRA_DEFAULTS, ...(config.groups.defaults || {}) };
    this.store = new AtomicJsonStore(path.join(dataDir, 'groups.json'), { groups: {} });
  }

  get(groupId) {
    const saved = this.store.data.groups[groupId] || {};
    const out = { ...this.defaults };
    for (const f of FIELDS) {
      if (saved[f] !== undefined) out[f] = saved[f];
    }
    return out;
  }

  update(groupId, patch) {
    const cur = { ...(this.store.data.groups[groupId] || {}) };
    for (const f of FIELDS) {
      if (patch[f] !== undefined) cur[f] = patch[f];
    }
    this.store.data.groups[groupId] = cur;
    this.store.markDirty();
    return this.get(groupId);
  }

  flush() {
    this.store.flush();
  }

  close() {
    this.store.close();
  }
}
