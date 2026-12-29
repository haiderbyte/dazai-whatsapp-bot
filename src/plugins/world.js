/**
 * ملف: src/plugins/world.js
 * الوظيفة: إضافات 1.10.0 مستوحاة من مستودعات بوتات واتساب أجنبية (Baileys)
 *         وأعيدت كتابتها عربية بإطارات البوت:
 *         - «.اكس» (ttt): لعبة إكس-أو ضد البوت (Zyntrix-sudo/baileys-whatsapp-bot).
 *         - «.وداع»: تشغيل/إيقاف رسالة الوداع عند خروج عضو وتعديل نصها
 *           (TobyG74/ChisatoBOT: setleave).
 *         - «.بث»: رسالة من المالك لكل المجموعات التي فيها البوت
 *           (zelvarys/incognito-bot: broadcast).
 */

import { DIVIDER, kv, ORN } from '../lib/frames.js';
import { normalizeArabic, formatNumber } from '../lib/text.js';
import { normalizeToggle } from './ai.js';

const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6]
];

/** لوحة إكس-أو جديدة فارغة (9 خانات) */
export function newTttBoard() {
  return Array(9).fill('');
}

/** الفائز في اللوحة: 'X' أو 'O' أو 'draw' أو null (ما زالت مستمرة) */
export function tttWinner(board = []) {
  for (const [a, b, c] of WIN_LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a];
  }
  return board.every((v) => Boolean(v)) ? 'draw' : null;
}

/** اختيار حركة البوت 'O': يربح إن أمكن، يصدّ X، ثم المركز/الزاوية/أول فراغ */
export function tttBotMove(board = []) {
  const empty = board.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
  if (!empty.length) return -1;
  const tryWin = (mark) => {
    for (const i of empty) {
      const copy = [...board];
      copy[i] = mark;
      if (tttWinner(copy) === mark) return i;
    }
    return -1;
  };
  const win = tryWin('O');
  if (win >= 0) return win;
  const block = tryWin('X');
  if (block >= 0) return block;
  if (!board[4]) return 4;
  const corners = [0, 2, 6, 8].filter((i) => !board[i]);
  if (corners.length) return corners[0];
  return empty[0];
}

/** خانات اللوحة للعرض (الخانة الفارغة تظهر برقمها 1-9) */
export function tttBoardLines(board = []) {
  const cell = (i) => board[i] || String(i + 1);
  return [
    `${ORN.bar} ${cell(0)} ┃ ${cell(1)} ┃ ${cell(2)}`,
    `${ORN.bar} ${cell(3)} ┃ ${cell(4)} ┃ ${cell(5)}`,
    `${ORN.bar} ${cell(6)} ┃ ${cell(7)} ┃ ${cell(8)}`
  ];
}

function tttStore(ctx) {
  if (!ctx.runtime) ctx.runtime = {};
  if (!(ctx.runtime.gameState instanceof Map)) ctx.runtime.gameState = new Map();
  return ctx.runtime.gameState;
}

function tttKey(ctx) {
  return `ttt:${ctx.jid}:${ctx.sender}`;
}

function recordTtt(ctx, board) {
  tttStore(ctx).set(tttKey(ctx), { kind: 'ttt', board, at: Date.now() });
}

function loadTtt(ctx) {
  const st = tttStore(ctx).get(tttKey(ctx));
  if (!st || st.kind !== 'ttt' || !Array.isArray(st.board)) return null;
  if (Date.now() - (st.at || 0) > 10 * 60 * 1000) {
    tttStore(ctx).delete(tttKey(ctx));
    return null;
  }
  return st.board;
}

function clearTtt(ctx) {
  tttStore(ctx).delete(tttKey(ctx));
}

function statusLabel(on) {
  return on ? '🟢 مفعّل' : '🔴 متوقف';
}

export const worldCommands = [
  {
    id: 'ttt',
    name: 'اكس',
    aliases: ['إكس', 'اكس_او', 'إكس_أو', 'xo', 'ttt', 'tic_tac_toe'],
    category: 'fun',
    description: 'لعبة إكس-أو ضد البوت بأرقام الخانات (1-9)',
    usage: '.اكس 5 (لعب الخانة 5) | .اكس جديد',
    async run(ctx) {
      const raw = String(ctx.rest || '').trim();
      const word = normalizeArabic(raw);
      let board = loadTtt(ctx);
      if (raw && ['جديد', 'جديده', 'بدايه', 'ابدأ', 'ريست', 'new', 'reset'].includes(word)) {
        board = null;
      }
      if (!board) {
        board = newTttBoard();
        if (!raw) {
          recordTtt(ctx, board);
          return ctx.panel('⭕❌ إكس-أو', [
            ...tttBoardLines(board),
            DIVIDER,
            'أنت X والبوت O. اكتب رقم الخانة: .اكس 5'
          ], {
            buttons: [
              { id: 'cmd:ttt', text: '📋 لعبة جديدة' },
              { id: 'cmd:menu', text: '📋 الأوامر' }
            ]
          });
        }
      }
      const moveToken = (raw.split(/\s+/)[0] || '').replace(/[^\d]/g, '');
      const move = moveToken ? Number(moveToken) : NaN;
      if (!Number.isInteger(move) || move < 1 || move > 9) {
        recordTtt(ctx, board);
        return ctx.reply('اكتب رقم الخانة من 1 إلى 9: .اكس 5');
      }
      const idx = move - 1;
      if (board[idx]) {
        recordTtt(ctx, board);
        return ctx.reply(`الخانة ${move} محجوزة — اختر خانة فاضية.\n${tttBoardLines(board).join('\n')}`);
      }
      board[idx] = 'X';
      let result = tttWinner(board);
      let botIdx = -1;
      if (!result) {
        botIdx = tttBotMove(board);
        if (botIdx >= 0) board[botIdx] = 'O';
        result = tttWinner(board);
      }
      if (result === 'X') {
        clearTtt(ctx);
        if (ctx.economy?.addGold) {
          try {
            ctx.economy.addXp(ctx.groupId, ctx.sender, 15);
            ctx.economy.addGold(ctx.groupId, ctx.sender, 25);
          } catch {
            // المكافأة اختيارية
          }
        }
        return ctx.panel('🎉 فزت!', [...tttBoardLines(board), DIVIDER, 'فزت على البوت 🎉 (+25 جولد و+15 خبرة)'], {
          buttons: [{ id: 'cmd:ttt', text: '📋 لعبة جديدة' }, { id: 'cmd:menu', text: '📋 الأوامر' }]
        });
      }
      if (result === 'draw') {
        clearTtt(ctx);
        return ctx.panel('🤝 تعادل', [...tttBoardLines(board), DIVIDER, 'تعادل! جرّب مرة ثانية'], {
          buttons: [{ id: 'cmd:ttt', text: '📋 لعبة جديدة' }, { id: 'cmd:menu', text: '📋 الأوامر' }]
        });
      }
      if (result === 'O') {
        clearTtt(ctx);
        return ctx.panel('😅 خسرت', [...tttBoardLines(board), DIVIDER, `البوت لعب الخانة ${botIdx + 1} وفاز`], {
          buttons: [{ id: 'cmd:ttt', text: '📋 لعبة جديدة' }, { id: 'cmd:menu', text: '📋 الأوامر' }]
        });
      }
      recordTtt(ctx, board);
      return ctx.panel('⭕❌ إكس-أو', [
        ...tttBoardLines(board),
        DIVIDER,
        `لعبت ${move}، والبوت لعب ${botIdx + 1}. دورك: .اكس <رقم>`
      ], {
        buttons: [{ id: 'cmd:ttt', text: '📋 لعبة جديدة' }, { id: 'cmd:menu', text: '📋 الأوامر' }]
      });
    }
  },
  {
    id: 'goodbye',
    name: 'وداع',
    aliases: ['الوداع', 'رساله_الوداع', 'رسالة_الوداع', 'goodbye', 'leave'],
    category: 'admin',
    adminOnly: true,
    groupOnly: true,
    description: 'تشغيل/إيقاف رسالة الوداع عند خروج عضو وتعديل نصها',
    usage: '.وداع تشغيل | ايقاف | نص مع السلامة {name}',
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const first = ctx.args[0];
      const rest = String(ctx.rest || '');
      if (!first) {
        const p = ctx.cfg.prefixes[0];
        return ctx.panel('👋 رسالة الوداع', [
          kv('الحالة', statusLabel(cur.goodbye)),
          kv('النص', cur.goodbyeText),
          DIVIDER,
          `${p}وداع تشغيل | ${p}وداع ايقاف`,
          `${p}وداع نص مع السلامة {name}`
        ], {
          buttons: [
            { id: 'cmd:goodbye', text: '📋 تحديث' },
            { id: 'cmd:menu', text: '📋 القائمة' }
          ]
        });
      }
      const word = normalizeArabic(first);
      if (word === 'نص' || word === 'النص') {
        const newText = rest.slice(first.length).trim();
        if (!newText) return ctx.reply('اكتب النص بعد كلمة «نص»، واستخدم {name} للإشارة إلى العضو.');
        ctx.groups.update(ctx.jid, { goodbyeText: newText.slice(0, 300) });
        return ctx.panel('✅ تحديث نص الوداع', [newText.slice(0, 300)]);
      }
      const toggle = normalizeToggle(first);
      if (toggle === null) {
        return ctx.reply(`الأوامر: ${ctx.cfg.prefixes[0]}وداع تشغيل / ايقاف / نص <النص>`);
      }
      ctx.groups.update(ctx.jid, { goodbye: toggle });
      return ctx.panel('👋 رسالة الوداع', [`الوداع: ${statusLabel(toggle)}`]);
    }
  },
  {
    id: 'broadcast',
    name: 'بث',
    aliases: ['اذاعه', 'إذاعة', 'بث_للمجموعات', 'broadcast'],
    category: 'owner',
    ownerOnly: true,
    description: 'إرسال رسالة من المالك لكل المجموعات التي فيها البوت (للمالك فقط)',
    usage: '.بث <الرسالة>',
    async run(ctx) {
      const message = String(ctx.rest || '').trim();
      if (!message) return ctx.reply('اكتب الرسالة بعد الأمر: .بث <الرسالة>');
      if (typeof ctx.sock?.groupFetchAllParticipating !== 'function') {
        return ctx.reply('جلب قائمة المجموعات غير متاح حاليًا.');
      }
      let groups = {};
      try {
        groups = await ctx.sock.groupFetchAllParticipating();
      } catch {
        return ctx.reply('تعذّر جلب قائمة المجموعات.');
      }
      const jids = Object.keys(groups || {});
      if (!jids.length) return ctx.reply('البوت مو موجود في أي مجموعة.');
      let sent = 0;
      let failed = 0;
      const body = `📣 رسالة من المطوّر:\n${message}`;
      for (const jid of jids) {
        try {
          await ctx.outbound.sendText(jid, body);
          sent += 1;
        } catch {
          failed += 1;
        }
      }
      return ctx.panel('📣 بث للمجموعات', [
        kv('أُرسلت', `${formatNumber(sent)} مجموعة`),
        kv('فشلت', `${formatNumber(failed)} مجموعة`),
        kv('المجموع', `${formatNumber(jids.length)}`)
      ]);
    }
  }
];
