/**
 * ملف: src/plugins/fun.js
 * الوظيفة: أوامر الألعاب والترفيه النظيفة: حجر/ورقة/مقص، كويز، ألغاز،
 *         تحدّي حسابي، تخمين رقم، صراحة/جرأة، نكت، حظ، نرد، عملة، قرعة،
 *         اسم عشوائي، وجواب (للإجابة على الألعاب النشطة).
 * كل الأوامر تفاعلية بالأزرار/القوائم، والحالة تُحفظ في الذاكرة فقط.
 */

import { frame, okFrame, errFrame, DIVIDER } from '../lib/frames.js';
import { normalizeArabic } from '../lib/text.js';
import { pickRandom, randomInt, parseChoices } from '../lib/tools.js';
import { dazaiGetFor, hasDazaiKey, notifyMissingKey } from '../lib/dazai-api.js';
import {
  RPS_CHOICES,
  judgeRps,
  botRpsChoice,
  pickQuiz,
  pickRiddle,
  JOKES,
  TRUTHS,
  DARES,
  FORTUNES,
  RANDOM_NAMES,
  mathQuestion,
  newGuessGame,
  checkGuess,
  speedPoints,
  SPEED_LIMIT_MS
} from '../data/games.js';

const STATE_TTL_MS = 10 * 60 * 1000;

/** مخزن حالة الألعاب لكل محادثة/عضو (في الذاكرة فقط) */
export function gameState(runtime) {
  if (!runtime) return new Map();
  if (!(runtime.gameState instanceof Map)) runtime.gameState = new Map();
  return runtime.gameState;
}

/** مفتاح حالة اللعبة لمحادثة وعضو معيّن */
export function stateKey(ctx) {
  return `${ctx.jid}:${ctx.sender}`;
}

/** يقرأ حالة اللعبة النشطة للعضو إن لم تنتهِ مدتها */
export function getGame(ctx) {
  const map = gameState(ctx.runtime);
  const st = map.get(stateKey(ctx));
  if (!st) return null;
  if (Date.now() - (st.at || 0) > STATE_TTL_MS) {
    map.delete(stateKey(ctx));
    return null;
  }
  return st;
}

/** يخزّن حالة لعبة جديدة للعضو */
export function setGame(ctx, state) {
  gameState(ctx.runtime).set(stateKey(ctx), { ...state, at: Date.now() });
}

/** يحذف حالة اللعبة */
export function clearGame(ctx) {
  gameState(ctx.runtime).delete(stateKey(ctx));
}

/** يمنح مكافأة صغيرة عند الفوز (اختياري حسب توفر الاقتصاد) */
function rewardWin(ctx, xp = 15, gold = 25) {
  if (!ctx.economy) return;
  ctx.economy.addXp(ctx.groupId, ctx.sender, xp);
  ctx.economy.addGold(ctx.groupId, ctx.sender, gold);
  // 1.10.23: نقاط تفاعل تُحتسب في «.نشاطي» و«.توب»
  try {
    if (typeof ctx.economy.addPoints === 'function') ctx.economy.addPoints(ctx.groupId, ctx.sender, 5);
  } catch {
    // النقاط تحسينية
  }
}

/** يسجّل لعبة لعبها العضو (لشارات وإحصاءات «.نشاطي») */
function recordPlay(ctx, won = false) {
  try {
    const e = ctx.economy;
    if (!e?.getUser || !e?.setUser) return;
    const u = e.getUser(ctx.groupId, ctx.sender, { create: true });
    e.setUser(ctx.groupId, ctx.sender, {
      played: (u.played || 0) + 1,
      wins: (u.wins || 0) + (won ? 1 : 0)
    });
  } catch {
    // تحسيني
  }
}

export const funCommands = [
  {
    id: 'rps',
    name: 'حجره',
    aliases: ['حجر', 'حجر_ورقه_مقص', 'حجر_ورقة_مقص', 'rps'],
    category: 'member',
    description: 'لعبة حجر ورقة مقص بأزرار تفاعلية',
    usage: '.حجره حجر | ورقه | مقص',
    async run(ctx) {
      const rawChoice = (ctx.rest || '').trim();
      const choice = RPS_CHOICES[normalizeArabic(rawChoice)] || RPS_CHOICES[rawChoice];
      if (!choice) {
        const lines = ['اختر أحد الخيارات الثلاثة:', '✊ حجر — ✋ ورقة — ✌️ مقص'];
        return ctx.replyButtons({
          title: '🪨📄✂️ حجر ورقة مقص',
          body: frame('🪨📄✂️ حجر ورقة مقص', lines),
          footer: 'اختر',
          buttons: [
            { id: 'rps:حجر', text: '✊ حجر' },
            { id: 'rps:ورقة', text: '✋ ورقة' },
            { id: 'rps:مقص', text: '✌️ مقص' }
          ]
        });
      }
      const bot = botRpsChoice();
      const result = judgeRps(choice, bot);
      const label = { win: '🎉 فزت!', lose: '😅 خسرت!', draw: '🤝 تعادل!' }[result];
      if (result === 'win') rewardWin(ctx);
      return ctx.panel('🪨📄✂️ النتيجة', [
        `اخترت: ${choice}`,
        `الخصم اختار: ${bot}`,
        DIVIDER,
        label,
        result === 'win' ? '+25 جولد و+15 خبرة' : 'جرّب مرة ثانية'
      ], {
        buttons: [
          { id: 'cmd:rps', text: '📋 مرة ثانية' },
          { id: 'cmd:menu', text: '📋 الأوامر' }
        ]
      });
    }
  },
  {
    id: 'quiz',
    name: 'كويز',
    aliases: ['اسئله', 'أسئلة', 'quiz', 'trivia'],
    category: 'member',
    description: 'سؤال كويز بخيارات تفاعلية',
    usage: '.كويز',
    async run(ctx) {
      const q = pickQuiz();
      setGame(ctx, { kind: 'quiz', answer: q.answer, question: q.q });
      const rows = q.options.map((opt, i) => ({ id: `ans:${i}`, title: opt }));
      return ctx.panelList(
        '🧠 كويز',
        ['اختر الإجابة الصحيحة من القائمة:', q.q],
        [{ title: 'الإجابات', rows }],
        { buttonText: 'أجب', listTitle: 'كويز' }
      );
    }
  },
  {
    id: 'riddle',
    name: 'لغز',
    aliases: ['الغاز', 'ألغاز', 'riddle'],
    category: 'fun',
    description: 'لغز شعبي مع إجابة مخفية',
    usage: '.لغز',
    async run(ctx) {
      const r = pickRiddle();
      setGame(ctx, { kind: 'riddle', answer: r.a, question: r.q });
      return ctx.replyButtons({
        title: '🧩 لغز',
        body: frame('🧩 لغز', [r.q, DIVIDER, 'اكتب إجابتك بأمر: .جواب كلمتك']),
        footer: '🧩',
        buttons: [
          { id: 'ans:__reveal__', text: '⚡ إظهار الإجابة' },
          { id: 'cmd:riddle', text: '📋 لغز آخر' }
        ]
      });
    }
  },
  {
    id: 'math',
    name: 'تحدي',
    aliases: ['تحدي_حسابي', 'رياضيات', 'math'],
    category: 'fun',
    description: 'تحدّي حساب سريع (سهل/متوسط/صعب)',
    usage: '.تحدي سهل',
    async run(ctx) {
      const level = (ctx.args[0] || 'سهل').trim();
      const map = { سهل: 'easy', متوسط: 'medium', صعب: 'hard', easy: 'easy', medium: 'medium', hard: 'hard' };
      const lvl = map[normalizeArabic(level)] || 'easy';
      const q = mathQuestion(lvl);
      setGame(ctx, { kind: 'math', answer: q.answer });
      return ctx.replyButtons({
        title: '🧮 تحدّي حسابي',
        body: frame('🧮 تحدّي حسابي', [q.text, DIVIDER, 'اكتب: .جواب ثم النتيجة']),
        footer: '🧮',
        buttons: [{ id: 'cmd:math', text: '📋 سؤال جديد' }]
      });
    }
  },
  {
    id: 'guess',
    name: 'تخمين',
    aliases: ['خمن', 'guess'],
    category: 'member',
    description: 'لعبة تخمين رقم بين 1 و100',
    usage: '.تخمين',
    async run(ctx) {
      const g = newGuessGame();
      setGame(ctx, { kind: 'guess', target: g.target, tries: 0 });
      return ctx.replyButtons({
        title: '🔢 تخمين الرقم',
        body: frame('🔢 تخمين الرقم', [
          'فكّرت في رقم بين 1 و100',
          'اكتب: .جواب 50 (وسأقول أكبر أو أصغر)'
        ]),
        footer: '🔢',
        buttons: [{ id: 'cmd:menu', text: '📋 الأوامر' }]
      });
    }
  },
  {
    id: 'answer',
    name: 'جواب',
    aliases: ['اجابه', 'إجابة', 'answer'],
    category: 'fun',
    description: 'إجابة على الكويز/اللغز/التحدي/التخمين النشط',
    usage: '.جواب 42',
    async run(ctx) {
      const st = getGame(ctx);
      if (!st) return ctx.reply(errFrame('ما عندك لعبة نشطة. ابدأ بـ .كويز أو .لغز أو .تخمين'));
      const value = (ctx.rest || '').trim();
      if (!value) return ctx.reply(errFrame('اكتب إجابتك بعد الأمر.'));

      if (st.kind === 'quiz') {
        clearGame(ctx);
        const idx = Number(value);
        const answer = Number.isInteger(idx) && idx === st.answer;
        if (answer) rewardWin(ctx);
        return ctx.panel(answer ? '✅ إجابة صحيحة' : '❌ إجابة خاطئة', [
          `السؤال: ${st.question}`,
          answer ? 'أحسنت! +25 جولد و+15 خبرة' : 'حاول في سؤال جديد'
        ], {
          buttons: [{ id: 'cmd:quiz', text: '📋 سؤال جديد' }]
        });
      }

      if (st.kind === 'riddle') {
        if (normalizeArabic(value) === '__reveal__' || value === '__reveal__') {
          clearGame(ctx);
          return ctx.panel('🧩 إجابة اللغز', [`السؤال: ${st.question}`, `الإجابة: ${st.answer}`], {
            buttons: [{ id: 'cmd:riddle', text: '📋 لغز آخر' }]
          });
        }
        const norm = normalizeArabic(value);
        const ansNorm = normalizeArabic(st.answer);
        const matched = ansNorm
          .split(/[\/\s]+/)
          .filter((w) => w.length >= 3)
          .some((w) => norm.includes(w));
        if (matched) {
          clearGame(ctx);
          rewardWin(ctx);
          return ctx.panel('✅ صح!', [`الإجابة: ${st.answer}`, '+25 جولد و+15 خبرة'], {
            buttons: [{ id: 'cmd:riddle', text: '📋 لغز آخر' }]
          });
        }
        return ctx.reply(errFrame('ليست الإجابة الصحيحة، حاول مرة ثانية أو اطلب .جواب __reveal__'));
      }

      if (st.kind === 'math') {
        clearGame(ctx);
        const num = Number(normalizeArabic(value).replace(/[^\d.-]/g, ''));
        const good = Number.isFinite(num) && num === st.answer;
        if (good) rewardWin(ctx);
        return ctx.panel(good ? '✅ صح' : '❌ خطأ', [good ? 'حسبتها صح! +25 جولد و+15 خبرة' : `الإجابة الصحيحة: ${st.answer}`], {
          buttons: [{ id: 'cmd:math', text: '📋 سؤال جديد' }]
        });
      }

      if (st.kind === 'guess') {
        const g = { target: st.target, tries: st.tries || 0 };
        const res = checkGuess(g, normalizeArabic(value).replace(/[^\d]/g, ''));
        if (!res.ok) return ctx.reply(errFrame(res.error));
        if (res.result === 'correct') {
          clearGame(ctx);
          rewardWin(ctx, 20, 40);
          return ctx.panel('🎯 أصبت الرقم!', [`الرقم كان ${st.target}`, `عدد المحاولات: ${g.tries}`, '+40 جولد و+20 خبرة'], {
            buttons: [{ id: 'cmd:guess', text: '📋 لعبة جديدة' }]
          });
        }
        setGame(ctx, { kind: 'guess', target: st.target, tries: g.tries });
        return ctx.replyButtons({
          title: '🔢 تخمين الرقم',
          body: frame('🔢 تخمين الرقم', [
            res.result === 'low' ? 'الرقم أكبر ⬆️' : 'الرقم أصغر ⬇️',
            `المحاولة رقم ${g.tries}`
          ]),
          footer: '🔢',
          buttons: [{ id: 'cmd:menu', text: '📋 الأوامر' }]
        });
      }

      if (st.kind === 'tf') {
        clearGame(ctx);
        const norm = normalizeArabic(value);
        const saidTrue = ['صح', 'صحيح', 'نعم', 'true', '1'].includes(norm);
        const saidFalse = ['خطا', 'خطأ', 'لا', 'false', '0'].includes(norm);
        if (!saidTrue && !saidFalse) return ctx.reply(errFrame('اكتب: .جواب صح أو .جواب خطأ'));
        const good = (saidTrue && st.answer === true) || (saidFalse && st.answer === false);
        recordPlay(ctx, good);
        if (good) rewardWin(ctx);
        return ctx.panel(good ? '✅ صح' : '❌ خطأ', [
          `السؤال: ${st.question}`,
          good ? 'إجابة صحيحة! +25 جولد و+15 خبرة' : `الإجابة الصحيحة: ${st.answer ? 'صح' : 'خطأ'}`
        ], {
          buttons: [{ id: 'cmd:truefalse', text: '📋 سؤال جديد' }]
        });
      }

      if (st.kind === 'wyr') {
        clearGame(ctx);
        const norm = normalizeArabic(value);
        const choseA = ['a', 'ا', 'أول', 'اول', '١'].includes(norm);
        const choseB = ['b', 'ب', 'ثاني', '٢'].includes(norm);
        if (!choseA && !choseB) return ctx.reply(errFrame('اختر أ أو ب: .جواب أ'));
        const choice = choseA ? st.optionA : st.optionB;
        recordPlay(ctx, false);
        rewardWin(ctx);
        return ctx.panel('🤔 اختيارك', [choice, DIVIDER, '+25 جولد و+15 خبرة'], {
          buttons: [{ id: 'cmd:wyr', text: '📋 سؤال جديد' }]
        });
      }

      if (st.kind === 'speed') {
        clearGame(ctx);
        const elapsed = Math.max(0, Number(ctx.now()) - Number(st.startedAt || 0));
        const limit = Number(st.limitMs) || SPEED_LIMIT_MS;
        const num = Number(normalizeArabic(value).replace(/[^\d-]/g, ''));
        const good = Number.isFinite(num) && num === st.answer;
        const inTime = good && elapsed <= limit;
        const pts = inTime ? speedPoints(elapsed, limit) : 0;
        recordPlay(ctx, inTime);
        if (inTime && pts > 0) {
          try {
            if (typeof ctx.economy?.addPoints === 'function') {
              ctx.economy.addPoints(ctx.groupId, ctx.sender, pts);
            }
          } catch {
            // النقاط تحسينية
          }
        }
        if (!good) {
          return ctx.panel('❌ خطأ', [
            `السؤال: ${st.question}`,
            `الإجابة الصحيحة: ${st.answer}`,
            'جرّب مرة ثانية: .دقه'
          ], {
            buttons: [{ id: 'cmd:speed', text: '📋 مرة ثانية' }]
          });
        }
        if (!inTime) {
          return ctx.panel('⏰ انتهى الوقت', [
            `السؤال: ${st.question}`,
            `الإجابة الصحيحة: ${st.answer}`,
            'الوقت كان 15 ثانية — جرّب مرة ثانية'
          ], {
            buttons: [{ id: 'cmd:speed', text: '📋 مرة ثانية' }]
          });
        }
        return ctx.panel('⚡ دقه!', [
          `السؤال: ${st.question}`,
          `الإجابة: ${st.answer}`,
          `الزمن: ${(elapsed / 1000).toFixed(1)} ثانية`,
          DIVIDER,
          `+${pts} نقطة تفاعل ⭐`
        ], {
          buttons: [{ id: 'cmd:speed', text: '📋 مرة ثانية' }, { id: 'cmd:mypoints', text: '📋 نشاطي' }]
        });
      }

      clearGame(ctx);
      recordPlay(ctx, false);
      return ctx.reply(errFrame('نوع لعبة غير معروف.'));
    }
  },
  {
    id: 'truth',
    name: 'صراحه',
    aliases: ['صراحة', 'truth'],
    category: 'fun',
    description: 'سؤال صراحة عشوائي (خفيف ونظيف)',
    usage: '.صراحه',
    async run(ctx) {
      return ctx.replyButtons({
        title: '🎭 صراحة',
        body: frame('🎭 صراحة', [pickRandom(TRUTHS)]),
        footer: '🎭',
        buttons: [
          { id: 'cmd:truth', text: '📋 سؤال آخر' },
          { id: 'cmd:dare', text: '📋 جرأة' }
        ]
      });
    }
  },
  {
    id: 'dare',
    name: 'جرأه',
    aliases: ['جرأة', 'dare'],
    category: 'fun',
    description: 'تحدي جرأة عشوائي (آمن وبسيط)',
    usage: '.جرأه',
    async run(ctx) {
      return ctx.replyButtons({
        title: '🔥 جرأة',
        body: frame('🔥 جرأة', [pickRandom(DARES)]),
        footer: '🔥',
        buttons: [
          { id: 'cmd:dare', text: '📋 تحدي آخر' },
          { id: 'cmd:truth', text: '📋 صراحة' }
        ]
      });
    }
  },
  {
    id: 'joke',
    name: 'نكته',
    aliases: ['نكتة', 'ضحك', 'سؤال', 'سوال', 'joke'],
    category: 'fun',
    description: 'نكتة خفيفة (Dazai API أو محلية)',
    usage: '.نكته',
    async run(ctx) {
      if (hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        const res = await dazaiGetFor(ctx, '/api/joke', {});
        if (res.ok && res.data?.setup) {
          const lines = [String(res.data.setup), String(res.data.punchline || '')].filter(Boolean);
          return ctx.replyButtons({
            title: '😄 نكتة',
            body: frame('😄 نكتة', lines),
            footer: '😄',
            buttons: [{ id: 'cmd:joke', text: '📋 نكتة ثانية' }]
          });
        }
        ctx.logger?.warn?.({ err: res.error?.message }, 'فشل جلب نكتة من Dazai API، نجرب المحلية');
      } else {
        await notifyMissingKey(ctx);
      }
      return ctx.replyButtons({
        title: '😄 نكتة',
        body: frame('😄 نكتة', [pickRandom(JOKES)]),
        footer: '😄',
        buttons: [{ id: 'cmd:joke', text: '📋 نكتة ثانية' }]
      });
    }
  },
  {
    id: 'fortune',
    name: 'حظ',
    aliases: ['فال', 'fortune'],
    category: 'fun',
    description: 'عبارة حظ عشوائية لليوم',
    usage: '.حظ',
    async run(ctx) {
      return ctx.panel('🍀 حظك اليوم', [pickRandom(FORTUNES)], {
        buttons: [{ id: 'cmd:fortune', text: '📋 مرة ثانية' }]
      });
    }
  },
  {
    id: 'dice',
    name: 'نرد',
    aliases: ['dice', 'dado'],
    category: 'fun',
    description: 'رمي نرد عشوائي (1-6)',
    usage: '.نرد',
    async run(ctx) {
      const n = randomInt(1, 6);
      const faces = ['', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣'];
      return ctx.panel('🎲 نرد', [`رميت النرد: ${faces[n]} (${n})`], {
        buttons: [{ id: 'cmd:dice', text: '📋 رمي مرة ثانية' }]
      });
    }
  },
  {
    id: 'coin',
    name: 'عمله',
    aliases: ['عملة', 'قلابه', 'coin'],
    category: 'fun',
    description: 'قلب عملة: صورة أم كتابة',
    usage: '.عمله',
    async run(ctx) {
      const r = pickRandom(['صورة 🪙', 'كتابة ✍️']);
      return ctx.panel('🪙 عملة', [`النتيجة: ${r}`], {
        buttons: [{ id: 'cmd:coin', text: '📋 مرة ثانية' }]
      });
    }
  },
  {
    id: 'choose',
    name: 'اقرع',
    aliases: ['قرعه', 'قرعة', 'اختر', 'choose'],
    category: 'fun',
    description: 'يختار خيارًا عشوائيًا من قائمة (افصل بفواصل)',
    usage: '.اقرع شاي، قهوة، عصير',
    async run(ctx) {
      const choices = parseChoices(ctx.rest);
      if (choices.length < 2) {
        return ctx.reply(errFrame('اكتب خيارين على الأقل مفصولين بفواصل أو أسطر.'));
      }
      return ctx.panel('🎰 القرعة', [`الخيارات: ${choices.join(' • ')}`, `الفائز: ${pickRandom(choices)}`], {
        buttons: [{ id: 'cmd:choose', text: '📋 قرعة جديدة' }]
      });
    }
  },
  {
    id: 'randomName',
    name: 'اسم_عشوائي',
    aliases: ['اسم عشوائي', 'عشوائي', 'name'],
    category: 'fun',
    description: 'اسم عربي عشوائي',
    usage: '.اسم_عشوائي',
    async run(ctx) {
      return ctx.panel('🪪 اسم عشوائي', [`الاسم: ${pickRandom(RANDOM_NAMES)}`], {
        buttons: [{ id: 'cmd:randomName', text: '📋 اسم ثاني' }]
      });
    }
  }
];
