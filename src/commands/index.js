/**
 * ملف: src/commands/index.js
 * الوظيفة: سجل الأوامر المركزي — يجمع كل ملفات الإضافات (plugins) ويبني
 *         فهرسين: بالاسم العربي المُطبَّع وبالمعرّف الإنجليزي.
 * إضافة أمر جديد = إضافته في ملف plugin وتسجيله هنا.
 */

import { normalizeArabic } from '../lib/text.js';
import { generalCommands } from '../plugins/general.js';
import { funCommands } from '../plugins/fun.js';
import { economyCommands } from '../plugins/economy.js';
import { shopCommands } from '../plugins/shop.js';
import { aiCommands } from '../plugins/ai.js';
import { toolsCommands } from '../plugins/tools.js';
import { adminCommands } from '../plugins/admin.js';
import { stickerCommands } from '../plugins/stickers.js';
import { ownerCommands } from '../plugins/owner.js';

/**
 * يبني السجل من كل الأوامر (مع إمكانية تمرير أوامر إضافية للاختبارات).
 * يرمي خطأ عند تكرار معرّف أو اسم أمر.
 */
export function buildRegistry(extraCommands = []) {
  const list = [
    ...generalCommands,
    ...funCommands,
    ...economyCommands,
    ...shopCommands,
    ...aiCommands,
    ...toolsCommands,
    ...adminCommands,
    ...stickerCommands,
    ...ownerCommands,
    ...extraCommands
  ];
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
