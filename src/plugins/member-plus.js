/**
 * ملف: src/plugins/member-plus.js
 * الوظيفة: أوامر أعضاء إضافية لقسم «أوامر الأعضاء» (member):
 *   - .دقه: تحدّي سرعة — تظهر عملية حسابية بسيطة والوقت 15 ثانية،
 *     والإجابة عبر .جواب، والنقاط بحسب السرعة (data/games.js: speedPoints).
 *   - .هات: اقتباس عربي عشوائي سريع (Dazai API أو دفتر دزاري) مع نقاط تفاعل.
 * لا صلاحيات إدارية ولا مالك؛ النقاط تُحفظ في economy.json مثل بقية أوامر الأعضاء.
 * إضافة 1.10.25.
 */

import { DIVIDER, kv, errFrame } from '../lib/frames.js';
import { formatNumber } from '../lib/text.js';
import { newSpeedChallenge, SPEED_LIMIT_MS } from '../data/games.js';
import { fetchArabicQuote } from './quotes.js';
import { setGame } from './fun.js';

/** يضيف نقاط تفاعل للعضو (بلا كسر إن غاب مخزن الاقتصاد) */
function awardPoints(ctx, n) {
  try {
    if (ctx.economy?.addPoints) ctx.economy.addPoints(ctx.groupId, ctx.sender, n);
  } catch {
    // النقاط تحسينية
  }
  return n;
}

export const memberPlusCommands = [
  {
    id: 'speed',
    name: 'دقه',
    aliases: ['دقة', 'سرعة_التحدي', 'تحدي_السرعة', 'تحدي_السرعه', 'speed'],
    category: 'member',
    description: 'تحدّي سرعة: حلّ العملية خلال 15 ثانية وخذ نقاطًا بحسب سرعتك',
    usage: '.دقه ثم .جواب النتيجة',
    async run(ctx) {
      const q = newSpeedChallenge();
      setGame(ctx, {
        kind: 'speed',
        question: q.text,
        answer: q.answer,
        startedAt: Number(ctx.now()),
        limitMs: SPEED_LIMIT_MS
      });
      return ctx.panel('⚡ تحدي السرعة', [
        `احسب بسرعة: ${q.text} = ؟`,
        kv('الوقت', `${Math.round(SPEED_LIMIT_MS / 1000)} ثانية`),
        DIVIDER,
        'اكتب إجابتك: .جواب النتيجة'
      ], {
        buttons: [{ id: 'cmd:mypoints', text: '📋 نشاطي' }]
      });
    }
  },
  {
    id: 'hat',
    name: 'هات',
    aliases: ['هات_قول', 'هات_اقتباس', 'هاتلي_قول', 'hat'],
    category: 'member',
    description: 'اقتباس عربي عشوائي سريع مع نقاط تفاعل',
    usage: '.هات',
    async run(ctx) {
      if (!ctx?.cfg) return ctx.reply?.(errFrame('الإعدادات غير متاحة.', 'هات'));
      const q = await fetchArabicQuote(ctx);
      const pts = awardPoints(ctx, 1 + Math.floor(Math.random() * 3));
      const lines = [q.text];
      if (q.author) lines.push(`— ${q.author}`);
      lines.push(DIVIDER, `+${formatNumber(pts)} نقطة تفاعل ⭐`);
      return ctx.panel('💬 هات', lines, {
        footer: q.source ? `المصدر: ${q.source}` : undefined,
        buttons: [{ id: 'cmd:hat', text: '📋 هات غيرها' }, { id: 'cmd:menu', text: '📋 الأوامر' }]
      });
    }
  }
];
