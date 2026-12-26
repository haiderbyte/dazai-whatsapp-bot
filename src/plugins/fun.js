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
  checkGuess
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
}

export const funCommands = [
  {
    id: 'rps',
    name: 'حجره',
    aliases: ['حجر', 'حجر_ورقه_مقص', 'حجر_ورقة_مقص', 'rps'],
    category: 'fun',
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
          footer: 'محمد • haiderbyte',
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
          { id: 'cmd:rps', text: 'مرة ثانية' },
          { id: 'cmd:menu', text: 'الأوامر' }
        ]
      });
    }
  },
  {
    id: 'quiz',
    name: 'كويز',
    aliases: ['اسئله', 'أسئلة', 'quiz', 'trivia'],
    category: 'fun',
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
        footer: 'محمد • haiderbyte',
        buttons: [
          { id: 'ans:__reveal__', text: 'إظهار الإجابة' },
          { id: 'cmd:riddle', text: 'لغز آخر' }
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
        footer: 'محمد • haiderbyte',
        buttons: [{ id: 'cmd:math', text: 'سؤال جديد' }]
      });
    }
  },
  {
    id: 'guess',
    name: 'تخمين',
    aliases: ['خمن', 'guess'],
    category: 'fun',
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
        footer: 'محمد • haiderbyte',
        buttons: [{ id: 'cmd:menu', text: 'الأوامر' }]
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
          buttons: [{ id: 'cmd:quiz', text: 'سؤال جديد' }]
        });
      }

      if (st.kind === 'riddle') {
        if (normalizeArabic(value) === '__reveal__' || value === '__reveal__') {
          clearGame(ctx);
          return ctx.panel('🧩 إجابة اللغز', [`السؤال: ${st.question}`, `الإجابة: ${st.answer}`], {
            buttons: [{ id: 'cmd:riddle', text: 'لغز آخر' }]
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
            buttons: [{ id: 'cmd:riddle', text: 'لغز آخر' }]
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
          buttons: [{ id: 'cmd:math', text: 'سؤال جديد' }]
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
            buttons: [{ id: 'cmd:guess', text: 'لعبة جديدة' }]
          });
        }
        setGame(ctx, { kind: 'guess', target: st.target, tries: g.tries });
        return ctx.replyButtons({
          title: '🔢 تخمين الرقم',
          body: frame('🔢 تخمين الرقم', [
            res.result === 'low' ? 'الرقم أكبر ⬆️' : 'الرقم أصغر ⬇️',
            `المحاولة رقم ${g.tries}`
          ]),
          footer: 'محمد • haiderbyte',
          buttons: [{ id: 'cmd:menu', text: 'الأوامر' }]
        });
      }

      clearGame(ctx);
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
        footer: 'محمد • haiderbyte',
        buttons: [
          { id: 'cmd:truth', text: 'سؤال آخر' },
          { id: 'cmd:dare', text: 'جرأة' }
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
        footer: 'محمد • haiderbyte',
        buttons: [
          { id: 'cmd:dare', text: 'تحدي آخر' },
          { id: 'cmd:truth', text: 'صراحة' }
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
            footer: 'محمد • haiderbyte',
            buttons: [{ id: 'cmd:joke', text: 'نكتة ثانية' }]
          });
        }
        ctx.logger?.warn?.({ err: res.error?.message }, 'فشل جلب نكتة من Dazai API، نجرب المحلية');
      } else {
        await notifyMissingKey(ctx);
      }
      return ctx.replyButtons({
        title: '😄 نكتة',
        body: frame('😄 نكتة', [pickRandom(JOKES)]),
        footer: 'محمد • haiderbyte',
        buttons: [{ id: 'cmd:joke', text: 'نكتة ثانية' }]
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
        buttons: [{ id: 'cmd:fortune', text: 'مرة ثانية' }]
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
        buttons: [{ id: 'cmd:dice', text: 'رمي مرة ثانية' }]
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
        buttons: [{ id: 'cmd:coin', text: 'مرة ثانية' }]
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
        buttons: [{ id: 'cmd:choose', text: 'قرعة جديدة' }]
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
        buttons: [{ id: 'cmd:randomName', text: 'اسم ثاني' }]
      });
    }
  }
];
