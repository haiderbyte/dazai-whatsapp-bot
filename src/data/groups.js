import path from 'node:path';
import { AtomicJsonStore } from '../lib/store.js';

const FIELDS = ['welcome', 'welcomeText', 'goodbye', 'goodbyeText', 'antilink', 'antilinkAction', 'warnsToKick', 'revealDeleted', 'muted'];

/** إعدادات كل مجموعة (ترحيب، مكافحة روابط، كشف المحذوف) */
export class GroupSettingsStore {
  constructor({ dataDir, config }) {
    this.defaults = config.groups.defaults;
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
