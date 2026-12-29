/**
 * ملف: src/plugins/extra-games.js
 * الوظيفة: ألعاب إضافية لقسم الألعاب (fun) — 1.12.0:
 *   - .كره_الحظ (كرة الحظ / 8ball): سؤال ويجيب جواب عشوائي من كرة الحظ.
 *   - .مناجم (minesweeper): شبكة 5×5 فيها 4 ألغام، اكشف الخانات بلا انفجار.
 *   - .تاروت (tarot): بطاقة تاروت عشوائية من الـ22 الكبرى مع معناها.
 * كل المحتوى نظيف، والحالة في الذاكرة فقط مثل بقية الألعاب.
 */

import { DIVIDER, kv } from '../lib/frames.js';
import { normalizeDigits } from '../lib/text.js';
import { pickRandom } from '../lib/tools.js';
import { setGame, getGame, clearGame } from './fun.js';

/** أجوبة كرة الحظ */
export const EIGHT_BALL_ANSWERS = [
  'نعم بالتأكيد ✅',
  'الجواب نعم 👍',
  'بلا شك ✨',
  'غالبًا نعم 🌤️',
  'الأفضل أن تنتظر قليلًا ⏳',
  'ما أقدر أجزم الآن 🤔',
  'لا تعتمد على ذلك ❌',
  'الجواب لا 🚫',
  'بعيد كل البعد 🌙',
  'الفرص ضعيفة 😕',
  'اسأل مرة ثانية بعد شوي 🔄',
  'النجوم تقول: نعم 🌟',
  'الطريق واضح، توكّل 🛤️',
  'فكّر في الأمر مرة أخرى 💭',
  'ربما، لكن ليس الآن 🕰️',
  'هذا القرار بيدك أنت 🎯',
  'تفاءل، الخير قادم 🌈',
  'لا تستعجل على النتيجة 🍃',
  'نعم، لكن بعد صبر 🤲',
  'الأمر يحتاج نظرة أعمق 🔍'
];

/** بطاقات التاروت الكبرى الـ22 مع معانيها المختصرة */
export const TAROT_CARDS = [
  { name: 'المجنون', emoji: '🃏', meaning: 'بداية جديدة، مغامرة، وثقة بالطريق' },
  { name: 'الساحر', emoji: '🧙', meaning: 'إرادة وقدرة على تحقيق ما تريد' },
  { name: 'الكاهنة', emoji: '🌙', meaning: 'حدس وحكمة داخلية، أصغِ لقلبك' },
  { name: 'الإمبراطورة', emoji: '👑', meaning: 'خصب ورخاء وعناية بالنمو' },
  { name: 'الإمبراطور', emoji: '🏛️', meaning: 'نظام، سلطة، وقيادة حكيمة' },
  { name: 'الكبير', emoji: '📿', meaning: 'تقاليد وتوجيه من شخص حكيم' },
  { name: 'العاشقان', emoji: '💞', meaning: 'ارتباط، اختيار من القلب، وانسجام' },
  { name: 'العربة', emoji: '🛞', meaning: 'انتصار وتقدّم وسيطرة على المسار' },
  { name: 'القوة', emoji: '🦁', meaning: 'شجاعة وصبر وقوة داخلية هادئة' },
  { name: 'الناسك', emoji: '🕯️', meaning: 'تأمل وبحث عن الحكمة' },
  { name: 'عجلة الحظ', emoji: '🎡', meaning: 'تغيّر وتحوّل، فرصة تدور لك' },
  { name: 'العدالة', emoji: '⚖️', meaning: 'توازن وإنصاف ونتيجة عادلة' },
  { name: 'المعلّق', emoji: '🙃', meaning: 'توقف وتأجيل ونظرة من زاوية جديدة' },
  { name: 'الموت', emoji: '🦋', meaning: 'نهاية مرحلة وبداية أخرى (تغيّر لا فناء)' },
  { name: 'الاعتدال', emoji: '🍶', meaning: 'وسطية وهدوء وتوازن بين الأمور' },
  { name: 'الشيطان', emoji: '⛓️', meaning: 'رغبة أو قيد يحتاج وعيًا وتحررًا' },
  { name: 'البرج', emoji: '⚡', meaning: 'تغيّر مفاجئ يهدم ما لا يصلح' },
  { name: 'النجمة', emoji: '⭐', meaning: 'أمل وتجدد وشفاء بعد تعب' },
  { name: 'القمر', emoji: '🌕', meaning: 'غموض وأحلام وأمور غير واضحة بعد' },
  { name: 'الشمس', emoji: '☀️', meaning: 'فرح ونجاح ووضوح وتجدد' },
  { name: 'الحساب', emoji: '🔔', meaning: 'نتيجة بعد الصبر واستعادة التوازن' },
  { name: 'العالم', emoji: '🌍', meaning: 'إتمام وانجاز واكتمال دورة' }
];

/** يسحب بطاقة تاروت عشوائية (ممكن معكوسة) */
export function drawTarot(rng = Math.random) {
  const card = pickRandom(TAROT_CARDS, rng);
  const reversed = rng() < 0.35;
  return { card, reversed };
}

/** ينشئ شبكة مناجم جديدة (5×5 و4 ألغام) */
export function createMinesGame({ size = 5, mines = 4, rng = Math.random } = {}) {
  const total = size * size;
  const mineSet = new Set();
  let guard = 0;
  while (mineSet.size < mines && guard < total * 5) {
    mineSet.add(Math.floor(rng() * total));
    guard += 1;
  }
  const cells = [];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const isMine = mineSet.has(r * size + c);
      let adjacent = 0;
      if (!isMine) {
        for (let dr = -1; dr <= 1; dr += 1) {
          for (let dc = -1; dc <= 1; dc += 1) {
            if (!dr && !dc) continue;
            const rr = r + dr;
            const cc = c + dc;
            if (rr >= 0 && rr < size && cc >= 0 && cc < size && mineSet.has(rr * size + cc)) adjacent += 1;
          }
        }
      }
      cells.push({ mine: isMine, n: adjacent, open: false });
    }
  }
  return { size, mines: mineSet.size, cells, opened: 0, safeCount: total - mineSet.size };
}

/** يرسم لوحة المناجم: ⬜ مخفية، 💣 لغم، أرقام للخلايا المفتوحة */
export function renderMinesBoard(state) {
  const size = Number(state?.size) || 5;
  const nums = ['0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣'];
  const rows = [];
  for (let r = 0; r < size; r += 1) {
    const rowNum = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'][r] || `${r + 1}`;
    let line = `${rowNum} `;
    for (let c = 0; c < size; c += 1) {
      const cell = state.cells[r * size + c];
      if (!cell) line += '⬜';
      else if (cell.open) line += cell.mine ? '💣' : nums[cell.n] || '▫️';
      else line += '⬜';
    }
    rows.push(line);
  }
  return rows.join('\n');
}

/** يكشف خانة في لوحة المناجم (r و c صفريّتان) */
export function revealMinesCell(state, r, c) {
  const size = Number(state?.size) || 5;
  if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0 || r >= size || c >= size) {
    return { ok: false, error: 'الإحداثيات خارج الشبكة' };
  }
  const cell = state.cells[r * size + c];
  if (!cell) return { ok: false, error: 'خانة غير صالحة' };
  if (cell.open) return { ok: false, error: 'already' };
  cell.open = true;
  if (cell.mine) {
    for (const x of state.cells) if (x.mine) x.open = true;
    return { ok: true, mine: true, hitMine: true, win: false };
  }
  state.opened = (state.opened || 0) + 1;
  const win = state.opened >= state.safeCount;
  return { ok: true, mine: false, hitMine: false, number: cell.n, win };
}

/** يمنح مكافأة صغيرة عند الفوز باللعبة */
function rewardWin(ctx, { xp = 15, gold = 25, points = 4 } = {}) {
  try {
    ctx.economy?.addXp?.(ctx.groupId, ctx.sender, xp);
    ctx.economy?.addGold?.(ctx.groupId, ctx.sender, gold);
    ctx.economy?.addPoints?.(ctx.groupId, ctx.sender, points);
  } catch {
    // المكافأة تحسينية
  }
}

export const extraGameCommands = [
  {
    id: 'eightBall',
    name: 'كره_الحظ',
    aliases: ['كره الحظ', 'كرة_الحظ', 'كرة الحظ', '8ball', 'الكره_السحريه'],
    category: 'fun',
    description: 'اسأل كرة الحظ سؤالًا واحصل على جواب عشوائي',
    usage: '.كره_الحظ هل أنجح في الامتحان؟',
    async run(ctx) {
      const question = String(ctx.rest || '').trim();
      if (!question) return ctx.reply('اكتب سؤالك بعد الأمر، مثال: .كره_الحظ هل أنجح؟');
      const answer = pickRandom(EIGHT_BALL_ANSWERS);
      return ctx.panel('🎱 كرة الحظ', [kv('سؤالك', question.slice(0, 120)), DIVIDER, answer], {
        buttons: [{ id: 'cmd:eightBall', text: '📋 سؤال آخر' }, { id: 'cmd:menu', text: '📋 الأوامر' }]
      });
    }
  },
  {
    id: 'mines',
    name: 'مناجم',
    aliases: ['المناجم', 'مينسويبر', 'minesweeper', 'mines'],
    category: 'fun',
    description: 'لعبة مناجم: شبكة 5×5 فيها 4 ألغام، اكشف الخانات بلا انفجار',
    usage: '.مناجم للتسجيل ثم .مناجم 2 3 لفتح خانة (صف ثم عمود)',
    async run(ctx) {
      const game = getGame(ctx);
      const rawArgs = (ctx.args || []).map((a) => normalizeDigits(String(a)).replace(/\D/g, '')).filter(Boolean);
      if (rawArgs.length < 2) {
        if (game?.kind === 'mines') {
          return ctx.panel('💣 مناجم', [
            renderMinesBoard(game),
            DIVIDER,
            'افتح خانة بالأمر: .مناجم <صف> <عمود> (1 إلى 5)',
            `المفتوح: ${game.opened || 0}/${game.safeCount}`
          ]);
        }
        const fresh = createMinesGame();
        setGame(ctx, { kind: 'mines', ...fresh });
        return ctx.panel('💣 مناجم', [
          renderMinesBoard(fresh),
          DIVIDER,
          'الشبكة 5×5 وفيها 4 ألغام 💣',
          'افتح خانة بالأمر: .مناجم <صف> <عمود>',
          'مثال: .مناجم 2 3'
        ], {
          buttons: [{ id: 'cmd:mines', text: '📋 مناجم جديدة' }]
        });
      }
      if (!game || game.kind !== 'mines') {
        return ctx.reply('ابدأ لعبة أولًا بالأمر .مناجم');
      }
      const r = Number(rawArgs[0]);
      const c = Number(rawArgs[1]);
      if (r < 1 || r > game.size || c < 1 || c > game.size) {
        return ctx.reply(`الإحداثيات لازم تكون بين 1 و ${game.size}. مثال: .مناجم 2 3`);
      }
      const res = revealMinesCell(game, r - 1, c - 1);
      if (!res.ok) {
        return ctx.reply(res.error === 'already' ? 'هذي الخانة مفتوحة من قبل.' : res.error);
      }
      if (res.hitMine) {
        clearGame(ctx);
        return ctx.panel('💥 انفجار!', [renderMinesBoard(game), DIVIDER, 'وقعت على لغم 😅 جرّب من جديد.'], {
          buttons: [{ id: 'cmd:mines', text: '📋 لعبة جديدة' }]
        });
      }
      if (res.win) {
        clearGame(ctx);
        rewardWin(ctx);
        return ctx.panel('🎉 فزت!', [
          renderMinesBoard(game),
          DIVIDER,
          'كشفت كل الخانات الآمنة ✅',
          '+25 جولد و+15 خبرة و+4 نقاط'
        ], {
          buttons: [{ id: 'cmd:mines', text: '📋 لعبة جديدة' }]
        });
      }
      setGame(ctx, game);
      return ctx.panel('💣 مناجم', [
        renderMinesBoard(game),
        DIVIDER,
        `فتحت (${r}، ${c}) — حولها ${res.number} لغم`,
        `المفتوح: ${game.opened}/${game.safeCount}`
      ]);
    }
  },
  {
    id: 'tarot',
    name: 'تاروت',
    aliases: ['التاروت', 'بطاقه_تاروت', 'بطاقة_تاروت', 'tarot'],
    category: 'fun',
    description: 'اسحب بطاقة تاروت عشوائية مع معناها',
    usage: '.تاروت',
    async run(ctx) {
      const { card, reversed } = drawTarot();
      const state = reversed ? 'معكوسة 🙃' : 'مستقيمة ✨';
      const lines = [
        `${card.emoji} البطاقة: ${card.name}`,
        kv('الوضع', state),
        kv('المعنى', card.meaning),
        DIVIDER,
        reversed ? 'المعكوسة غالبًا معناها أن الطاقة مؤجّلة أو تحتاج نظرة مختلفة.' : 'خذها كإشارة خفيفة ليومك.',
        '— تنبيه: للتسلية فقط'
      ];
      return ctx.panel('🔮 تاروت', lines, {
        buttons: [{ id: 'cmd:tarot', text: '📋 بطاقة أخرى' }]
      });
    }
  }
];
