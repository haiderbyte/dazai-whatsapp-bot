/**
 * ملف: test/member-commands.test.js
 * اختبارات 1.10.23: أوامر الأعضاء الجديدة (حب، توافق، نسبة، رقم، برج، ...،
 *         نشاطي، توب، ستريك، شارات)، تخزين نقاط التفاعل في طبقة البيانات،
 *         وحماية البوت من الطرد/التنزيل.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildRegistry } from '../src/commands/index.js';
import { EconomyStore } from '../src/data/economy.js';
import { matchPercent, zodiacOf, pickTrueFalse } from '../src/data/member.js';
import { dayStamp, parseDateParts, progressBar, badgesOf, memberCommands, funRepeatLine } from '../src/plugins/member.js';
import {
  groupMemberCommands,
  buildGroupCategoryText,
  buildFullMenu,
  parseMenuArg
} from '../src/plugins/general.js';
import { protectBotFromGroupUpdates, setBotIdentity, isBotSelf } from '../src/lib/permissions.js';

function makeCtx(overrides = {}) {
  const sent = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dazai-member-'));
  const economy = new EconomyStore({ dataDir: dir, config: { xpPerLevel: 500 } });
  const ctx = {
    cfg: { prefixes: ['.'], botName: 'دزاري', timezone: 'Asia/Aden', economy: { xpPerLevel: 500 } },
    jid: 'g1@g.us',
    groupId: 'g1@g.us',
    sender: '967711111111@s.whatsapp.net',
    mentions: [],
    quotedSender: null,
    quotedParticipant: null,
    metadata: {
      participants: [
        { id: '967711111111@s.whatsapp.net' },
        { id: '967722222222@s.whatsapp.net' }
      ]
    },
    memberName: (j) => (String(j).includes('967711') ? 'أحمد' : 'سارة'),
    memberKey: (j) => j,
    memberMention: (j) => ({ text: `@${String(j).split('@')[0]}`, jids: [j] }),
    sock: { user: { id: '967778668253:5@s.whatsapp.net', lid: '999@lid' } },
    botJid: '967778668253:5@s.whatsapp.net',
    economy,
    args: [],
    rest: '',
    now: () => Date.UTC(2026, 11, 27, 12, 0, 0),
    reply: async (t) => sent.push(t),
    panel: async (title, lines) => sent.push(`${title}\n${(lines || []).join('\n')}`),
    replyButtons: async (spec) => sent.push(spec.body || ''),
    panelList: async (title, lines) => sent.push(`${title}\n${(lines || []).join('\n')}`),
    ...overrides
  };
  return { ctx, sent, economy };
}

test('1.10.23: أوامر الأعضاء الجديدة مسجّلة بأسمائها ومرادفاتها', () => {
  const reg = buildRegistry();
  const expected = {
    حب: 'love',
    توافق: 'compat',
    نسبة: 'percent',
    رقم: 'randnum',
    حروف: 'letters',
    برج: 'zodiac',
    جدول: 'times',
    عداد: 'countdown',
    اذكار: 'adhkar',
    نصيحه: 'advice',
    'لو خيروك': 'wyr',
    كذبه: 'lie',
    صحيح: 'truefalse',
    تكرار: 'repeat',
    مثل: 'proverb',
    معلومه: 'fact',
    عضو: 'memberpick',
    نشاطي: 'mypoints',
    توب: 'pointstop',
    ستريك: 'streak',
    شارات: 'badges',
    دعاء: 'dua',
    قرار: 'decide'
  };
  for (const [name, id] of Object.entries(expected)) {
    const hit = reg.findByName(name);
    assert.ok(hit, `أمر غير مسجّل: ${name}`);
    assert.equal(hit.id, id, `اسم ${name} يشير إلى ${hit.id}`);
  }
  // أوامر الأعضاء الجديدة بلا صلاحيات إدارية/مالك
  for (const cmd of memberCommands) {
    assert.ok(cmd.description && cmd.description.length > 0);
    assert.ok(!cmd.adminOnly && !cmd.ownerOnly);
  }
});

test('1.10.23: دوال المحتوى تحسب نسبًا ثابتة وأبراجًا صحيحة', () => {
  assert.equal(matchPercent('أحمد', 'سارة'), matchPercent('سارة', 'أحمد'));
  const p = matchPercent('أحمد', 'سارة');
  assert.ok(p >= 1 && p <= 100);
  assert.equal(zodiacOf(12, 25).name, 'الجدي');
  assert.equal(zodiacOf(1, 10).name, 'الجدي');
  assert.equal(zodiacOf(3, 25).name, 'الحمل');
  assert.equal(zodiacOf(8, 15).name, 'الأسد');
  assert.equal(zodiacOf(13, 40), null);
  assert.equal(progressBar(50), '▰▰▰▰▰▱▱▱▱▱');
  const q = pickTrueFalse(() => 0);
  assert.equal(typeof q.answer, 'boolean');
});

test('1.10.23: قراءة التاريخ وستريك اليوم وشارات العضو', () => {
  assert.deepEqual(parseDateParts(['2027-01-05']), { year: 2027, month: 1, day: 5 });
  assert.deepEqual(parseDateParts(['5', '12']), { day: 5, month: 12, year: null });
  assert.deepEqual(parseDateParts(['25', '12']), { day: 25, month: 12, year: null });
  assert.equal(dayStamp(Date.UTC(2026, 11, 27, 12, 0, 0), 'Asia/Aden'), '2026-12-27');
  const badges = badgesOf({ played: 1, bestStreak: 7, points: 50, wins: 5 });
  assert.equal(badges.find((b) => b.id === 'start').earned, true);
  assert.equal(badges.find((b) => b.id === 'points200').earned, false);
});

test('1.10.23: .حب يحسب النسبة و.نسبة و.رقم و.جدول تردّ بالعربية', async () => {
  const love = memberCommands.find((c) => c.id === 'love');
  const { ctx, sent } = makeCtx({ rest: 'سارة' });
  await love.run(ctx);
  assert.ok(sent.join(' ').includes('نسبة الحب'));
  assert.ok(sent.join(' ').includes('سارة'));

  const percent = memberCommands.find((c) => c.id === 'percent');
  const p = makeCtx({ args: ['25', '200'], rest: '25 200' });
  await percent.run(p.ctx);
  assert.ok(p.sent.join(' ').includes('50'));

  const times = memberCommands.find((c) => c.id === 'times');
  const t = makeCtx({ args: ['3'], rest: '3' });
  await times.run(t.ctx);
  assert.ok(t.sent.join(' ').includes('3 × 12 = 36'));
});

test('1.10.23: نقاط التفاعل والستريك تُخزَّن في economy.json وتظهر في .نشاطي/.توب', async () => {
  const { ctx, economy, sent } = makeCtx();
  const streak = memberCommands.find((c) => c.id === 'streak');
  await streak.run(ctx);
  const u = economy.getUser(ctx.groupId, ctx.sender);
  assert.ok(u.points > 0, 'لازم يضيف نقاط تفاعل');
  assert.equal(u.streak, 1);
  assert.ok(u.lastStreak, 'لازم يحفظ تاريخ آخر ستريك');
  // نفس اليوم لا يزيد الستريك
  const before = u.points;
  await streak.run(ctx);
  assert.equal(economy.getUser(ctx.groupId, ctx.sender).points, before);

  const my = memberCommands.find((c) => c.id === 'mypoints');
  sent.length = 0;
  await my.run(ctx);
  assert.ok(sent.join(' ').includes('نقاط التفاعل'));

  const top = memberCommands.find((c) => c.id === 'pointstop');
  sent.length = 0;
  await top.run(ctx);
  assert.ok(sent.join(' ').includes('توب النشاط'));
  assert.ok(sent.join(' ').includes('أحمد'));
});

test('1.10.23: حماية البوت من الطرد والتنزيل في groupParticipantsUpdate', async () => {
  setBotIdentity({ id: '967778668253:5@s.whatsapp.net', lid: '999@lid' });
  const calls = [];
  const sock = {
    user: { id: '967778668253:5@s.whatsapp.net', lid: '999@lid' },
    groupParticipantsUpdate: async (jid, list, action) => {
      calls.push({ jid, list, action });
      return [{ status: '200' }];
    }
  };
  protectBotFromGroupUpdates(sock);
  assert.equal(isBotSelf('967778668253@s.whatsapp.net', sock.user), true);
  // محاولة طرد البوت وحده تُتجاهل ولا تصل لواتساب
  const onlyBot = await sock.groupParticipantsUpdate('g@g.us', ['967778668253@s.whatsapp.net'], 'remove');
  assert.deepEqual(onlyBot, []);
  assert.equal(calls.length, 0);
  // مع عضو آخر: يُستثنى البوت ويُطرد الآخر
  await sock.groupParticipantsUpdate('g@g.us', ['967778668253@s.whatsapp.net', '967722222222@s.whatsapp.net'], 'remove');
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].list, ['967722222222@s.whatsapp.net']);
  // تنزيل البوت من الإشراف ممنوع أيضًا
  await sock.groupParticipantsUpdate('g@g.us', ['967778668253@s.whatsapp.net'], 'demote');
  assert.equal(calls.length, 1);
});


test('1.10.24: الـ23 أمر أعضاء في قسم member وتظهر في قائمة أوامر الأعضاء و.الأوامر', () => {
  const reg = buildRegistry();
  for (const cmd of memberCommands) {
    assert.equal(cmd.category, 'member', `فئة خاطئة: ${cmd.name}`);
    assert.ok(cmd.description && cmd.description.length > 0);
  }
  const memberList = groupMemberCommands(reg);
  // كل الأوامر الـ23 تظهر مع أوامر الأعضاء (+ أوامر المجموعة القديمة)
  for (const cmd of memberCommands) {
    assert.ok(memberList.some((c) => c.id === cmd.id), `ناقص من أوامر الأعضاء: ${cmd.name}`);
  }
  const text = buildGroupCategoryText(reg, 'group_member', { prefix: '.' });
  for (const name of ['حب', 'توافق', 'نسبة', 'رقم', 'حروف', 'برج', 'جدول', 'عداد', 'اذكار', 'نصيحه', 'لو خيروك', 'كذبه', 'صحيح', 'تكرار', 'مثل', 'معلومه', 'عضو', 'نشاطي', 'توب', 'ستريك', 'شارات', 'دعاء', 'قرار']) {
    assert.ok(text.includes(name), `ناقص من نص أوامر الأعضاء: ${name}`);
  }
  const full = buildFullMenu(reg, { isOwner: true, isGroup: true, isAdmin: true }).join('\n');
  assert.ok(full.includes('أوامر الأعضاء'));
  assert.ok(full.includes('.تكرار'));
  assert.ok(full.includes('حب'));
  assert.equal(parseMenuArg('member').category, 'member');
});

test('1.10.24: .تكرار تنسيق مرح بأكثر من شكل', async () => {
  const repeat = memberCommands.find((c) => c.id === 'repeat');
  assert.equal(repeat.category, 'member');
  assert.ok(repeat.description.includes('مرح'));
  assert.notEqual(funRepeatLine('مرحبا', 0), funRepeatLine('مرحبا', 1));
  assert.ok(funRepeatLine('مرحبا', 1).includes('ـ'));
  assert.ok(funRepeatLine('مرحبا', 1).includes('😂'));
  assert.ok(funRepeatLine('مرحبا', 2).includes('م ر ح ب ا'));
  const { ctx, sent } = makeCtx({ args: ['3', 'مرحبا'], rest: '3 مرحبا' });
  await repeat.run(ctx);
  const out = sent.join('\n');
  assert.ok(out.includes('ـ'));
  assert.ok(out.includes('م ر ح ب ا'));
  assert.ok(out.includes('😂'));
});
