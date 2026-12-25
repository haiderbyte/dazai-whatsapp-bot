/**
 * ملف: test/world.test.js
 * اختبارات 1.10.0: لعبة إكس-أو «.اكس»، رسالة الوداع «.وداع»، وأمر البث «.بث».
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import { newTttBoard, tttWinner, tttBotMove, tttBoardLines } from '../src/plugins/world.js';
import { validateConfig } from '../src/config.js';

test('منطق إكس-أو: الفوز والتعادل وحركة البوت', () => {
  assert.deepEqual(newTttBoard(), Array(9).fill(''));
  assert.equal(tttWinner(['X', 'X', 'X', '', '', '', '', '', '']), 'X');
  assert.equal(tttWinner(['O', '', '', 'O', '', '', 'O', '', '']), 'O');
  assert.equal(tttWinner(['O', '', '', '', 'O', '', '', '', 'O']), 'O');
  assert.equal(tttWinner(['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', 'X']), 'draw');
  assert.equal(tttWinner(['X', 'O', '', '', '', '', '', '', '']), null);

  // البوت يكمل فوزه لو عنده فرصة
  const almostWin = ['O', 'O', '', 'X', 'X', '', '', '', ''];
  assert.equal(tttBotMove(almostWin), 2);
  // البوت يصدّ X لو X على وشك الفوز
  const mustBlock = ['X', 'X', '', 'O', '', '', '', '', ''];
  assert.equal(tttBotMove(mustBlock), 2);
  // يبدأ بالمركز لو اللوحة فاضية
  assert.equal(tttBotMove(newTttBoard()), 4);
  assert.ok(tttBoardLines(newTttBoard())[0].includes('1'));
});

test('أوامر 1.10.0 مسجّلة وبالصلاحيات الصحيحة', () => {
  const reg = buildRegistry();
  assert.equal(reg.findByName('اكس').id, 'ttt');
  assert.equal(reg.resolveCommandText('اكس 5').command.id, 'ttt');
  assert.equal(reg.resolveCommandText('اكس 5').rest, '5');
  assert.equal(reg.findById('ttt').category, 'fun');
  assert.equal(reg.findById('goodbye').category, 'admin');
  assert.equal(reg.findById('goodbye').adminOnly, true);
  assert.equal(reg.findById('goodbye').groupOnly, true);
  assert.equal(reg.findById('broadcast').ownerOnly, true);
  assert.equal(reg.findById('broadcast').category, 'owner');
});

function tttCtx() {
  const calls = [];
  const rewards = [];
  const ctx = {
    cfg: { prefixes: ['.'], botName: 'دزاري' },
    jid: 'g@g.us',
    sender: 'u@s.whatsapp.net',
    groupId: 'g@g.us',
    isOwner: true,
    runtime: { gameState: new Map() },
    rest: '',
    args: [],
    economy: {
      addXp: (...a) => rewards.push(['xp', ...a]),
      addGold: (...a) => rewards.push(['gold', ...a])
    },
    panel: async (title, lines) => calls.push({ type: 'panel', title, lines }),
    reply: async (text) => calls.push({ type: 'text', text })
  };
  return { ctx, calls, rewards };
}

test('.اكس يبدأ لعبة ثم يقبل حركة اللاعب ويرد بلوحة محدثة', async () => {
  const reg = buildRegistry();
  const cmd = reg.findById('ttt');
  const { ctx, calls } = tttCtx();
  await cmd.run(ctx);
  assert.equal(calls[0].type, 'panel');
  assert.ok(calls[0].title.includes('إكس-أو'));
  assert.ok(calls[0].lines.some((l) => l.includes('1 ┃ 2 ┃ 3')));

  ctx.rest = '5';
  await cmd.run(ctx);
  assert.equal(calls[1].type, 'panel');
  const joined = calls[1].lines.join('\n');
  assert.ok(joined.includes('X'));
  assert.ok(joined.includes('O'));

  // خانة محجوزة ترجع رسالة خطأ
  ctx.rest = '5';
  await cmd.run(ctx);
  assert.equal(calls[2].type, 'text');
  assert.ok(calls[2].text.includes('محجوزة'));
});

test('.وداع يبدّل حالة رسالة الوداع ويعدّل نصها', async () => {
  const reg = buildRegistry();
  const cmd = reg.findById('goodbye');
  const updates = [];
  const groupsState = { goodbye: false, goodbyeText: 'مع السلامة {name} 👋' };
  const calls = [];
  const ctx = {
    cfg: { prefixes: ['.'] },
    jid: 'g@g.us',
    rest: '',
    args: [],
    groups: {
      get: () => ({ ...groupsState }),
      update: (jid, patch) => {
        updates.push(patch);
        Object.assign(groupsState, patch);
      }
    },
    panel: async (t, lines) => calls.push({ t, lines }),
    reply: async (text) => calls.push({ text })
  };
  await cmd.run(ctx);
  assert.ok(calls[0].lines.some((l) => l.includes('مع السلامة')));

  ctx.rest = 'تشغيل';
  ctx.args = ['تشغيل'];
  await cmd.run(ctx);
  assert.equal(groupsState.goodbye, true);

  ctx.rest = 'نص وداعًا {name}';
  ctx.args = ['نص', 'وداعًا', '{name}'];
  await cmd.run(ctx);
  assert.equal(groupsState.goodbyeText, 'وداعًا {name}');
  assert.ok(updates.some((u) => u.goodbye === true));
  assert.ok(updates.some((u) => u.goodbyeText === 'وداعًا {name}'));
});

test('.بث يرسل الرسالة لكل المجموعات ويرجع عدّادًا', async () => {
  const reg = buildRegistry();
  const cmd = reg.findById('broadcast');
  const sent = [];
  const calls = [];
  const ctx = {
    cfg: { prefixes: ['.'] },
    rest: 'تحديث جديد للبوت',
    args: [],
    sock: {
      groupFetchAllParticipating: async () => ({
        'g1@g.us': {},
        'g2@g.us': {},
        'g3@g.us': {}
      })
    },
    outbound: {
      sendText: async (jid, text) => {
        if (jid === 'g2@g.us') throw new Error('fail');
        sent.push({ jid, text });
      }
    },
    panel: async (title, lines) => calls.push({ title, lines }),
    reply: async (text) => calls.push({ text })
  };
  await cmd.run(ctx);
  assert.equal(sent.length, 2);
  assert.ok(sent[0].text.includes('تحديث جديد للبوت'));
  assert.ok(calls[0].lines.some((l) => l.includes('2')));
  assert.ok(calls[0].lines.some((l) => l.includes('1')));
});

test('إعدادات الوداع الافتراضية موجودة في validateConfig', () => {
  const cfg = validateConfig({ ai: { baseUrl: 'https://example.com' } });
  assert.equal(cfg.groups.defaults.goodbye, false);
  assert.equal(cfg.groups.defaults.goodbyeText, 'مع السلامة {name} 👋');
});
