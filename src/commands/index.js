import { normalizeArabic } from '../lib/text.js';
import { generalCommands } from '../plugins/general.js';
import { economyCommands } from '../plugins/economy.js';
import { aiCommands } from '../plugins/ai.js';
import { adminCommands } from '../plugins/admin.js';

export function buildRegistry(extraCommands = []) {
  const list = [...generalCommands, ...economyCommands, ...aiCommands, ...adminCommands, ...extraCommands];
  const byName = new Map();
  const byId = new Map();
  for (const cmd of list) {
    if (!cmd?.id || !cmd?.name || typeof cmd.run !== 'function') {
      throw new Error('أمر غير صالح في السجل');
    }
    if (byId.has(cmd.id)) throw new Error(`معرّف أمر مكرر: ${cmd.id}`);
    byId.set(cmd.id, cmd);
    const names = [cmd.name, ...(cmd.aliases || [])];
    for (const n of names) {
      const key = normalizeArabic(n);
      if (!key) continue;
      if (byName.has(key) && byName.get(key).id !== cmd.id) {
        throw new Error(`اسم أمر مكرر: ${n}`);
      }
      byName.set(key, cmd);
    }
  }
  return {
    list,
    findByName(name) {
      return byName.get(normalizeArabic(name)) || null;
    },
    findById(id) {
      return byId.get(id) || null;
    }
  };
}
