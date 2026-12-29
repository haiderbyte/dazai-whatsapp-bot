/**
 * ملف: src/plugins/dev-commands.js
 * الوظيفة: أمر «.اوامر المطور» (ومرادفاته) للمالك فقط: يعرض كل أوامر
 *         المالك/المطوّر بإيموجي وشرح مختصر داخل إطار البوت.
 */

import { DIVIDER, ORN } from '../lib/frames.js';
import { formatNumber } from '../lib/text.js';
import { emojiForCommand } from '../data/command-meta.js';

/**
 * قائمة أوامر المالك والمطوّر: كل أمر ownerOnly أو في قسم owner، ومعه بطاقة
 * «.المطور»، مرتبة أبجديًا داخل القائمة.
 */
export function listOwnerCommands(registry) {
  return [...(registry?.list || [])]
    .filter((c) => !c.hidden && (c.ownerOnly || c.category === 'owner' || c.id === 'developer'))
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ar'));
}

export const devCommands = [
  {
    id: 'devCommands',
    name: 'اوامر_المطور',
    aliases: ['اوامر مطور', 'اوامر_مطور', 'اوامر المطور', 'امر_المطور', 'امر مطور', 'اوامر المطورين', 'devcommands'],
    category: 'owner',
    description: 'قائمة أوامر المالك والمطوّر بإيموجي وشرح مختصر (للمالك فقط)',
    usage: '.اوامر المطور | .اوامر_المطور',
    ownerOnly: true,
    async run(ctx) {
      const prefix = ctx.cfg?.prefixes?.[0] || '.';
      const cmds = listOwnerCommands(ctx.registry);
      const lines = [`${ORN.star} عدد أوامر المالك والمطوّر: ${formatNumber(cmds.length)}`];
      for (const c of cmds) {
        const name = String(c.name || '').replace(/_/g, ' ');
        const desc = String(c.description || '').slice(0, 90);
        lines.push(`${ORN.star} ${emojiForCommand(c)} ${prefix}${name} — ${desc}`);
      }
      lines.push(DIVIDER);
      lines.push(`${ORN.star} القائمة الكاملة: ${prefix}قائمة مالك`);
      return ctx.panel('👑 أوامر المطوّر', lines, {
        buttons: [
          { id: 'cmd:settings', text: '📋 الإعدادات' },
          { id: 'cmd:menu', text: '📋 القائمة' }
        ]
      });
    }
  }
];
