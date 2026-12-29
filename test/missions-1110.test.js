/**
 * ملف: test/missions-1110.test.js
 * اختبارات 1.11.0: نظام المهام اليومية/الأسبوعية (تقدّم، استلام، إعادة ضبط،
 * ستريك ومكافآته، مستويات ومضاعف نقاط) ومتجر النقاط (ألقاب/أدوات/مزايا،
 * شراء وخصم، مقتنياتي، لقب مخصص) وأزرار mission:/pshop:/shop: عبر المعالج.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EconomyStore, adenDayKey, adenWeekKey } from '../src/data/economy.js';
import {
  DAILY_MISSIONS,
  WEEKLY_MISSIONS,
  POINT_SHOP_ITEMS,
  MISSION_POINTS_PER_LEVEL,
  MISSION_LEVEL_BONUS,
  progressBar,
  findPointShopItem,
  findPointShopCategory,
  listPointShopItems,
  GAME_COMMAND_IDS
} from '../src/data/missions.js';
import { missionCommands, parseCustomTitleOrder, sanitizeTitleText, scopeFromArgs, missionLine } from '../src/plugins/missions.js';
import { buildRegistry } from '../src/commands/index.js';
import { MessageHandler } from '../src/handler.js';

const GROUP = '120363000000000000@g.us';
const SENDER = '967711111111@s.whatsapp.net';

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dz-missions-'));
  const economy = new EconomyStore({ dataDir: dir, config: { minTransfer: 10, xpPerLevel: 500 } });
  return { dir, economy };
}

function cleanup(dir, economy) {
  economy?.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
}

/** سياق أمر مصغّر يجمع ما يرسله الرد */
function makeCtx({ economy, now, sender = SENDER }) {
  const sent = [];
  const ctx = {
    jid: GROUP,
    groupId: GROUP,
    sender,
    mentions: [],
    quotedSender: null,
    quotedParticipant: null,
    isOwner: false,
    isGroup: true,
    args: [],
    rest: '',
    cfg: {
      timezone: 'Asia/Aden',
      botName: 'دزاري',
      economy: { xpPerLevel: 500, gemValue: 100, minTransfer: 10 }
    },
    now: () => now,
    economy,
    reply: async (body, opts = {}) => {
      sent.push({ kind: 'text', body, opts });
      return { ok: true };
    },
    panel: async (title, lines, opts = {}) => {
      sent.push({ kind: 'panel', title, lines, opts });
      return { ok: true };
    },
    panelList: async (title, lines, sections, opts = {}) => {
      sent.push({ kind: 'list', title, lines, sections, opts });
      return { ok: true };
    }
  };
  return { ctx, sent };
}

test('1.11.0: بيانات المهام والمتجر متسقة', () => {
  assert.ok(DAILY_MISSIONS.length >= 6);
  assert.ok(WEEKLY_MISSIONS.length >= 5);
  for (const m of [...DAILY_MISSIONS, ...WEEKLY_MISSIONS]) {
    assert.ok(m.id && m.title && m.metric && m.target > 0 && m.reward > 0);
    assert.ok(m.short && m.short.length <= 16);
  }
  const ids = [...DAILY_MISSIONS, ...WEEKLY_MISSIONS].map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length, 'معرّفات المهام فريدة');
  assert.ok(WEEKLY_MISSIONS.every((m) => m.scope === 'weekly'));
  assert.ok(DAILY_MISSIONS.every((m) => m.scope === 'daily'));
  assert.equal(findPointShopItem('لقب VIP').id, 'p_title_vip');
  assert.equal(findPointShopItem('لقب_مخصص').id, 'p_title_custom');
  assert.equal(findPointShopItem('حماية من السرقة').id, 'p_shield');
  assert.equal(findPointShopItem('x2').id, 'p_multiplier');
  assert.equal(findPointShopItem('غير موجود'), null);
  assert.equal(findPointShopCategory('ألقاب').id, 'titles');
  assert.equal(findPointShopCategory('tools').id, 'tools');
  assert.equal(listPointShopItems('titles').length, 5);
  assert.equal(listPointShopItems('tools').length, 5);
  assert.ok(listPointShopItems('perks').length >= 3);
  assert.equal(POINT_SHOP_ITEMS.p_title_vip.titleText, 'VIP 👑');
  assert.equal(progressBar(1, 2, 8), '▰▰▰▰▱▱▱▱ 1/2');
  assert.equal(progressBar(0, 10, 5), '▱▱▱▱▱ 0/10');
  assert.equal(progressBar(99, 10, 5), '▰▰▰▰▰ 10/10');
  assert.equal(sanitizeTitleText('  سطر\nثاني  '), 'سطر ثاني');
  assert.deepEqual(scopeFromArgs(['اسبوعي']), 'weekly');
  assert.deepEqual(scopeFromArgs(['weekly']), 'weekly');
  assert.deepEqual(scopeFromArgs([]), 'daily');
  assert.equal(parseCustomTitleOrder('لقب مخصص دزاي').extra, 'دزاي');
  assert.equal(parseCustomTitleOrder('لقب مخصص').extra, '');
  assert.equal(parseCustomTitleOrder('لقب VIP'), null);
  assert.ok(GAME_COMMAND_IDS.includes('rps'));
  assert.equal(missionLine({ ...DAILY_MISSIONS[0], progress: 20, claimed: false, ready: true }).includes('🎁'), true);
});

test('1.11.0: تقدّم المهام اليومية والأسبوعية وإعادة الضبط', () => {
  const { dir, economy } = tmpStore();
  try {
    const day1 = Date.UTC(2026, 11, 28, 8, 0, 0); // 28 ديسمبر 11:00 بتوقيت عدن
    economy.addMissionProgress(GROUP, SENDER, 'messages', 5, day1);
    economy.addMissionProgress(GROUP, SENDER, 'games', 1, day1);
    let board = economy.getMissionBoard(GROUP, SENDER, 'daily', day1);
    const msgs = board.missions.find((m) => m.id === 'd_msgs20');
    assert.equal(msgs.progress, 5);
    const weekly = economy.getMissionBoard(GROUP, SENDER, 'weekly', day1);
    assert.equal(weekly.missions.find((m) => m.id === 'w_msgs300').progress, 5);

    // Ø§ÙÙÙÙØªØ§ÙÙ: Ø§ÙÙÙÙ ÙÙØµÙÙØ± ÙØ§ÙØ£Ø³Ø¨ÙØ¹Ù ÙÙÙ
    const day2 = day1 + 24 * 3600 * 1000;
    economy.addMissionProgress(GROUP, SENDER, 'messages', 2, day2);
    board = economy.getMissionBoard(GROUP, SENDER, 'daily', day2);
    assert.equal(board.missions.find((m) => m.id === 'd_msgs20').progress, 2);
    const weekly2 = economy.getMissionBoard(GROUP, SENDER, 'weekly', day2);
    assert.equal(weekly2.missions.find((m) => m.id === 'w_msgs300').progress, 7);

    // Ø¨Ø¯Ø§ÙØ© Ø£Ø³Ø¨ÙØ¹ Ø¬Ø¯ÙØ¯ (Ø§ÙØ§Ø«ÙÙÙ Ø§ÙØªØ§ÙÙ): Ø§ÙØ£Ø³Ø¨ÙØ¹Ù ÙÙØµÙÙØ±
    const nextWeek = day2 + 7 * 24 * 3600 * 1000;
    const weekly3 = economy.getMissionBoard(GROUP, SENDER, 'weekly', nextWeek);
    assert.equal(weekly3.missions.find((m) => m.id === 'w_msgs300').progress, 0);
    assert.equal(adenDayKey(day1), '2026-12-28');
    assert.ok(adenWeekKey(day1));
  } finally {
    cleanup(dir, economy);
  }
});

test('1.11.0: Ø§Ø³ØªÙØ§ÙÙÙÙØ§Ù ÙØ§ÙÙÙØ§ÙØ¢Øª ÙÙØ§ÙØ£Ø© Ø¥ÙÙ Ø§ÙÙÙÙ  const { dir, economy } = tmpStore();
  try {
    const now = Date.UTC(2026, 11, 28, 9, 0, 0);
    const early = economy.claimMission(GROUP, SENDER, 'd_msgs20', now);
    assert.equal(early.ok, false);
    assert.equal(early.reason, 'not_done');

    economy.addMissionProgress(GROUP, SENDER, 'messages', 20, now);
    const claim = economy.claimMission(GROUP, SENDER, 'd_msgs20', now);
    assert.equal(claim.ok, true);
    assert.equal(claim.baseReward, 30);
    assert.ok(claim.streakBonus > 0, 'ÙÙØ§ÙØ£Ø© Ø§ÙØ³ØªØ±ÙÙ ØªÙØ¶Ø§Ù ÙÙÙÙØ§ÙÙÙÙÙØ©');
    assert.equal(claim.points, claim.gained);
    assert.equal(economy.claimMission(GROUP, SENDER, 'd_msgs20', now).reason, 'already');

    // إكمال بقية المهام اليومية يمنح مكافأة إكمال اليوم
    const targets = { commands: 5, games: 3, points: 50, purchases: 1, daily: 1, work: 2 };
    economy.addMissionProgress(GROUP, SENDER, 'messages', 30, now);
    for (const [metric, amount] of Object.entries(targets)) {
      economy.addMissionProgress(GROUP, SENDER, metric, amount, now);
    }
    const all = economy.claimAllMissions(GROUP, SENDER, 'daily', now);
    assert.equal(all.ok, true);
    assert.equal(all.count, DAILY_MISSIONS.length - 1);
    assert.ok(all.completionBonus > 0, 'ÙÙØ§ÙØ£Ø© Ø¥ÙÙ Ø§ÙÙÙØ§Ù§ÙÙÙÙÙØ© ÙØ¬ÙØ¯Ø©');
    const board = economy.getMissionBoard(GROUP, SENDER, 'daily', now);
    assert.equal(board.allClaimed, true);
  } finally {
    cleanup(dir, economy);
  }
});

test('1.11.0: الستريك اليومي ومكافآته والتجميد', () => {
  const { dir, economy } = tmpStore();
  try {
    const day1 = Date.UTC(2026, 11, 28, 8, 0, 0);
    const day2 = day1 + 24 * 3600 * 1000;
    const day3 = day2 + 24 * 3600 * 1000;
    const day4 = day3 + 24 * 3600 * 1000;
    assert.equal(economy.touchMissionStreak(GROUP, SENDER, day1).streak, 1);
    assert.equal(economy.touchMissionStreak(GROUP, SENDER, day1).changed, false);
    assert.equal(economy.touchMissionStreak(GROUP, SENDER, day2).streak, 2);
    const third = economy.touchMissionStreak(GROUP, SENDER, day3);
    assert.equal(third.streak, 3);
    assert.equal(third.milestoneBonus, 50);
    assert.equal(economy.getUser(GROUP, SENDER).points, 50);

    // انقطاع بيوم بلا تجميد = يرجع 1
    assert.equal(economy.touchMissionStreak(GROUP, SENDER, day4 + 24 * 3600 * 1000).streak, 1);

    // مع تجميد: يحمي الستريك ويستهلك واحدًا
    const { dir: dir2, economy: eco2 } = tmpStore();
    eco2.touchMissionStreak(GROUP, SENDER, day1);
    eco2.touchMissionStreak(GROUP, SENDER, day2);
    eco2.setUser(GROUP, SENDER, { streakFreeze: 1 });
    const afterGap = eco2.touchMissionStreak(GROUP, SENDER, day4);
    assert.equal(afterGap.usedFreeze, true);
    assert.equal(afterGap.streak, 2);
    assert.equal(afterGap.freezeLeft, 0);
    cleanup(dir2, eco2);
  } finally {
    cleanup(dir, economy);
  }
});

test('1.11.0: مضاعف النقاط والترقية ومكافأة المستوى', () => {
  const { dir, economy } = tmpStore();
  try {
    const now = Date.now();
    economy.setUser(GROUP, SENDER, { pointsMultiplierUntil: Date.now() + 3600 * 1000 });
    economy.addPoints(GROUP, SENDER, 100);
    let u = economy.getUser(GROUP, SENDER);
    assert.equal(u.points, 200, 'المضاعف يضاعف النقاط');
    assert.equal(u.totalPoints, 200);

    // كسر عتبة المستوى (300) يرقّي ويمنح 100 نقطة
    economy.setUser(GROUP, SENDER, { pointsMultiplierUntil: 0 });
    economy.addPoints(GROUP, SENDER, 100);
    u = economy.getUser(GROUP, SENDER);
    assert.equal(u.missionLevel, 2);
    assert.equal(u.totalPoints, MISSION_POINTS_PER_LEVEL + MISSION_LEVEL_BONUS);
    assert.equal(u.points, 200 + 100 + MISSION_LEVEL_BONUS);

    // مهمة «اجمع نقاطًا» تتقدم من النقاط المكتسبة
    const board = economy.getMissionBoard(GROUP, SENDER, 'daily', now);
    assert.ok(board.missions.find((m) => m.id === 'd_points50').progress >= 50);
  } finally {
    cleanup(dir, economy);
  }
});

test('1.11.0: أوامر المهام والمتجر مسجلة وتعمل', async () => {
  const reg = buildRegistry();
  assert.equal(reg.findByName('مهام').id, 'missions');
  assert.equal(reg.findByName('متجر').id, 'shop');
  assert.equal(reg.findByName('المتجر').id, 'shop');
  assert.equal(reg.findByName('شراء').id, 'buy');
  assert.equal(reg.findByName('مقتنياتي').id, 'myItems');
  assert.equal(reg.findByName('لقب').id, 'setTitle');
  assert.equal(reg.findByName('متجر_الجولد').id, 'goldshop');

  const { dir, economy } = tmpStore();
  try {
    const now = Date.UTC(2026, 11, 28, 9, 0, 0);
    const missionsCmd = reg.findById('missions');
    const { ctx, sent } = makeCtx({ economy, now });
    await missionsCmd.run(ctx);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].kind, 'panel');
    assert.ok(sent[0].lines.join('\n').includes('المستوى'));
    assert.ok(sent[0].opts.buttons.some((b) => b.id.startsWith('mission:')));

    // إكمال مهمة ثم زر استلامها
    economy.addMissionProgress(GROUP, SENDER, 'messages', 20, now);
    await missionsCmd.run({ ...ctx, rest: 'اسبوعي' });
    const weeklyPanel = sent[sent.length - 1];
    assert.equal(weeklyPanel.kind, 'panel');
    assert.ok(weeklyPanel.title.includes('الأسبوعية'));

    await missionsCmd.run({ ...ctx, rest: 'claim d_msgs20' });
    const claimPanel = sent[sent.length - 1];
    assert.ok(claimPanel.title.includes('استلام'));
    assert.ok(economy.getMissionBoard(GROUP, SENDER, 'daily', now).missions.find((m) => m.id === 'd_msgs20').claimed);

    // .متجر الرئيسية ثم قسم الألقاب
    const shopCmd = reg.findById('shop');
    await shopCmd.run({ ...ctx, rest: '' });
    const home = sent[sent.length - 1];
    assert.ok(home.opts.buttons.some((b) => b.id === 'pshop:titles'));
    await shopCmd.run({ ...ctx, rest: 'ألقاب' });
    const list = sent[sent.length - 1];
    assert.equal(list.kind, 'list');
    const rows = list.sections[0].rows;
    assert.ok(rows.some((r) => r.id === 'shop:p_title_vip'));
    assert.ok(rows.some((r) => r.id === 'shop:p_title_custom'));

    // شراء لقب VIP بالنقاط
    economy.setUser(GROUP, SENDER, { points: 1000 });
    const buyCmd = reg.findById('buy');
    await buyCmd.run({ ...ctx, rest: 'p_title_vip' });
    let u = economy.getUser(GROUP, SENDER);
    assert.equal(u.title, 'VIP ðŸ‘');
    assert.ok(u.points < 1000);
    assert.equal(u.owned.p_title_vip, 1);
    assert.equal(economy.getMissionBoard(GROUP, SENDER, 'daily', now).missions.find((m) => m.id === 'd_buy1').claimed, false);

    // ÙÙØ§Ø· ØºÙØ± ÙØ§ÙÙØ©: ÙØ§ Ø®ØµÙ before = economy.getUser(GROUP, SENDER).points;
    await buyCmd.run({ ...ctx, rest: 'ÙÙØ¨ Ø§ÙÙÙ' });
    assert.equal(economy.getUser(GROUP, SENDER).points, before);
    assert.equal(economy.getUser(GROUP, SENDER).title, 'VIP ðŸ‘');

    // ÙÙØ¨ØµØµ: ØªØ°ÙØ±Ø© Ø«ÙÙÙØ¨ ÙØ¶Ø¨Ø· Ø§ÙÙØµ
    economy.setUser(GROUP, SENDER, { points: 5000 });
    await buyCmd.run({ ...ctx, rest: 'ÙÙØ¨ ÙØµØµ' });
    assert.equal(economy.getUser(GROUP, SENDER).titleTokens, 1);
    const titleCmd = reg.findById('setTitle');
    await titleCmd.run({ ...ctx, rest: 'Ø£Ø³Ø·ÙØ±Ø© Ø§ÙØ­ÙØ´' });
    assert.equal(economy.getUser(GROUP, SENDER).title, 'Ø£Ø³Ø·ÙØ±Ø© Ø§ÙØ­ÙØ´');
    assert.equal(economy.getUser(GROUP, SENDER).titleTokens, 0);

    // .ÙØªÙÙØ§ØªÙ ÙØ¹Ø±Ø¶ Ø§ÙÙÙØ¨ ÙØ§ÙØ£ØµÙØ§Ù
    const itemsCmd = reg.findById('myItems');
    await itemsCmd.run(ctx);
    const itemsPanel = sent[sent.length - 1];
    assert.ok(itemsPanel.lines.join('\n').includes('Ø£Ø³Ø·ÙØ±Ø© Ø§ÙØ­ÙØ´'));

    // .Ø´Ø±Ø§Ø¡ ØµÙÙ Ù ÙØ± Ø§ÙØ¬ÙÙØ¯ Ø§ÙÙØ¯ÙÙÙÙ ÙÙØ£Ù§ÙÙØ¯ÙÙÙÙØ© â Ø°ÙØ¨)
    economy.setUser(GROUP, SENDER, { gold: 500 });
    await buyCmd.run({ ...ctx, rest: 'ÙÙÙØ©' });
    assert.equal(economy.countItem(GROUP, SENDER, 'coffee'), 1);
    assert.ok(economy.getUser(GROUP, SENDER).gold < 500);
  } finally {
    cleanup(dir, economy);
  }
});

test('1.11.0: Ø´Ø±Ø§Ø¡ Ø§ÙØ£Ø¯ÙØ§Øª ÙØ·Ø¨ÙÙ Ø¢Ø«Ø§Ø±ÙØ§ Ø¹ÙÙ Ø¨ÙØ§ÙØ§Øª Ø§ÙØ¹Ø¶Ù', async () => {
  const { dir, economy } = tmpStore();
  try {
    const now = Date.UTC(2026, 11, 28, 9, 0, 0);
    const { ctx, sent } = makeCtx({ economy, now });
    economy.setUser(GROUP, SENDER, { points: 10000, warns: 2, warnsAt: now, lastWork: now - 1000 });
    const buyCmd = missionCommands.find((c) => c.id === 'buy');

    await buyCmd.run({ ...ctx, rest: 'مضاعف نقاط' });
    let u = economy.getUser(GROUP, SENDER);
    assert.ok(u.pointsMultiplierUntil > now);

    await buyCmd.run({ ...ctx, rest: 'حماية' });
    u = economy.getUser(GROUP, SENDER);
    assert.ok(u.shieldUntil > now);
    assert.equal(economy.hasShield(GROUP, SENDER), true);

    await buyCmd.run({ ...ctx, rest: 'عضوية VIP' });
    u = economy.getUser(GROUP, SENDER);
    assert.ok(u.vipUntil > now);

    await buyCmd.run({ ...ctx, rest: 'مسح التحذيرات' });
    u = economy.getUser(GROUP, SENDER);
    assert.equal(u.warns, 0);

    await buyCmd.run({ ...ctx, rest: 'تجديد طاقة العمل' });
    u = economy.getUser(GROUP, SENDER);
    assert.equal(u.lastWork, 0);

    await buyCmd.run({ ...ctx, rest: 'تجميد الستريك' });
    u = economy.getUser(GROUP, SENDER);
    assert.equal(u.streakFreeze, 1);

    await buyCmd.run({ ...ctx, rest: 'رمز لون' });
    u = economy.getUser(GROUP, SENDER);
    assert.ok(u.color && u.colorName);

    const beforePoints = u.points;
    await buyCmd.run({ ...ctx, rest: 'صندوق هدايا' });
    u = economy.getUser(GROUP, SENDER);
    assert.ok(u.points !== beforePoints || u.gold > 0 || u.gems > 0 || u.xp > 0);
    assert.ok(sent.length > 0);
  } finally {
    cleanup(dir, economy);
  }
});

test('1.11.0: أزرار mission:/pshop:/shop: تعمل عبر معالج الرسائل', async () => {
  const { dir, economy } = tmpStore();
  try {
    const sent = [];
    const sock = {
      user: { id: '967700000001@s.whatsapp.net' },
      async groupMetadata() {
        return { id: GROUP, subject: 'تجربة', participants: [{ id: SENDER, admin: null }] };
      },
      async sendMessage(jid, content) {
        sent.push({ jid, content });
      },
      async sendPresenceUpdate() {},
      async profilePictureUrl() {
        return '';
      }
    };
    const cfg = {
      owners: ['967778668253'],
      prefixes: ['.'],
      botName: 'دزاري',
      timezone: 'Asia/Aden',
      limits: { maxConcurrentTasks: 5, maxMediaBytes: 1024 },
      economy: { xpPerLevel: 500, dailyCooldownMs: 86400000, gemValue: 100, minTransfer: 10 },
      readReceipts: false,
      viewOnceAutoSave: false
    };
    const outbound = {
      async sendText(jid, body, opts) {
        sent.push({ jid, body, opts });
        return { ok: true };
      },
      async sendButtons(jid, spec, opts) {
        sent.push({ jid, buttons: spec, opts });
        return { ok: true };
      },
      async sendList(jid, spec, opts) {
        sent.push({ jid, list: spec, opts });
        return { ok: true };
      },
      async sendListSafe(jid, spec, fallback, opts) {
        sent.push({ jid, list: spec, opts });
        return { ok: true };
      }
    };
    const services = {
      runtime: { stats: { messagesHandled: 0 }, chats: new Set() },
      groups: { get: () => ({ antilink: false, muted: [] }) },
      access: null,
      limiters: { commands: { check: () => ({ allowed: true, retryAfterMs: 0 }) }, ai: {} },
      cooldowns: { remaining: () => 0, set: () => {} },
      outbound,
      economy,
      registry: buildRegistry(),
      ai: {},
      stickers: {},
      images: {},
      saveConfig: () => {}
    };
    const logger = { debug() {}, warn() {}, error() {}, info() {} };
    const handler = new MessageHandler({ sock, cfg, logger, services });

    // رسالة عادية: تُحسب في تقدّم «أرسل رسائل» والمهمة التي تستخدم أوامر
    await handler.handleMessage({
      key: { remoteJid: GROUP, participant: SENDER, id: 'M1', fromMe: false },
      message: { conversation: '.مهام' },
      pushName: 'علي'
    });
    const board = economy.getMissionBoard(GROUP, SENDER, 'daily', Date.now());
    assert.ok(board.missions.find((m) => m.id === 'd_msgs20').progress >= 1);
    assert.ok(board.missions.find((m) => m.id === 'd_cmds5').progress >= 1);
    assert.ok(sent.some((s) => s.buttons && String(s.buttons.body).includes('المهام اليومية')));

    // زر استلام مهمة (mission:claim:d_msgs20)
    economy.addMissionProgress(GROUP, SENDER, 'messages', 20, Date.now());
    const before = economy.getUser(GROUP, SENDER).points;
    await handler.handleMessage({
      key: { remoteJid: GROUP, participant: SENDER, id: 'M2', fromMe: false },
      message: {
        interactiveResponseMessage: {
          nativeFlowResponseMessage: { paramsJson: JSON.stringify({ id: 'mission:claim:d_msgs20' }) }
        }
      }
    });
    assert.ok(economy.getUser(GROUP, SENDER).points > before);
    assert.equal(economy.getMissionBoard(GROUP, SENDER, 'daily', Date.now()).missions.find((m) => m.id === 'd_msgs20').claimed, true);

    // زر قسم في المتجر (pshop:titles) ثم زر شراء صنف (shop:p_title_star)
    await handler.handleMessage({
      key: { remoteJid: GROUP, participant: SENDER, id: 'M3', fromMe: false },
      message: { listResponseMessage: { singleSelectReply: { selectedRowId: 'pshop:titles' } } }
    });
    assert.ok(sent.some((s) => s.list && JSON.stringify(s.list).includes('shop:p_title_vip')));

    economy.setUser(GROUP, SENDER, { points: 2000 });
    await handler.handleMessage({
      key: { remoteJid: GROUP, participant: SENDER, id: 'M4', fromMe: false },
      message: { listResponseMessage: { singleSelectReply: { selectedRowId: 'shop:p_title_star' } } }
    });
    assert.equal(economy.getUser(GROUP, SENDER).title, 'نجم ⭐');
  } finally {
    cleanup(dir, economy);
  }
});
