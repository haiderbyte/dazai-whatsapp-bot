/**
 * ملف: src/plugins/missions.js
 * الوظيفة: نظام المهام والنقاط (إصدار 1.11.0) بأوامر قصيرة عربية وكل شيء بأزرار:
 *   - .مهام        : المهام اليومية والأسبوعية مع أشرطة تقدّم ومستوى وستريك،
 *                    وأزرار استلام لكل مهمة جاهزة + «استلام الكل» + التنقل.
 *   - .متجر        : متجر النقاط (أقسام: ألقاب / أدوات / مزايا) بقوائم تفاعلية،
 *                    اختيار الصنف يشتريه مباشرة عبر .شراء.
 *   - .شراء        : شراء صنف من متجر النقاط بالنقاط (ألقاب، VIP، حماية، مضاعف...)،
 *                    وإذا لم يطابق صنفًا هنا يمرّره لمتجر الجولد القديم.
 *   - .مقتنياتي    : الرصيد والمستوى واللقب والمزايا الفعّالة والأصناف المملوكة.
 *   - .لقب         : تعيين لقب مخصص بعد شراء «لقب مخصص» من المتجر.
 * الأزرار: mission:* لأوامر المهام، pshop:* لفتح قسم في المتجر، shop:<id> للشراء.
 */

import { DIVIDER, kv } from '../lib/frames.js';
import { formatNumber, normalizeArabic } from '../lib/text.js';
import { formatDuration } from '../lib/ratelimit.js';
import {
  MISSION_POINTS_PER_LEVEL,
  STREAK_MAX_BONUS_PERCENT,
  POINT_SHOP_ITEMS,
  POINT_SHOP_CATEGORIES,
  listPointShopItems,
  findPointShopItem,
  findPointShopCategory,
  pickShopColor,
  rollPointGift,
  progressBar
} from '../data/missions.js';
import { shopCommands } from './shop.js';

/** أمر الشراء القديم (متجر الجولد) — يُستدعى عند اختيار صنف ليس من متجر النقاط */
const legacyBuy = shopCommands.find((c) => c.id === 'buy');

/** نص المدة المتبقية بشكل مختصر */
function remaining(ms) {
  const n = Math.max(0, Number(ms) || 0);
  if (!n) return 'انتهت';
  return formatDuration(n);
}

/** ينظّف نص اللقب المخصص: سطر واحد بلا مسافات زائدة وبحد 24 حرفًا */
export function sanitizeTitleText(text) {
  return String(text ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
}

/** سطر مهمة داخل لوحة .مهام */
export function missionLine(m) {
  const status = m.claimed ? '✅' : m.ready ? `🎁 +${formatNumber(m.reward)}⭐` : `+${formatNumber(m.reward)}⭐`;
  return `${m.emoji} ${m.title} — ${progressBar(m.progress, m.target)} — ${status}`;
}

/** يرجع نطاق المهام (daily/weekly) من وسائط الأمر */
export function scopeFromArgs(args = []) {
  const norm = args.map((a) => normalizeArabic(a));
  const weeklyNames = [normalizeArabic('اسبوعي'), normalizeArabic('الأسبوع'), normalizeArabic('الاسبوع'), 'weekly'];
  return norm.some((a) => weeklyNames.includes(a)) ? 'weekly' : 'daily';
}

/** لوحة مهام العضو (يومية أو أسبوعية) مع أزرار الاستلام والتنقل */
async function openBoard(ctx, scope) {
  const economy = ctx.economy;
  if (!economy?.getMissionBoard) {
    return ctx.reply('نظام المهام غير متاح حاليًا.');
  }
  const now = Number(ctx.now()) || Date.now();
  if (economy.touchMissionStreak) economy.touchMissionStreak(ctx.groupId, ctx.sender, now);
  const board = economy.getMissionBoard(ctx.groupId, ctx.sender, scope, now);
  const u = board.user;
  const streak = Math.max(1, Number(u.missionStreak || 1));
  const level = Number(u.missionLevel || 1);
  const total = Number(u.totalPoints || 0);
  const inLevel = total % MISSION_POINTS_PER_LEVEL;
  const lines = [];
  if (u.title) lines.push(`🏷️ لقبك: ${u.title}`);
  lines.push(kv('المستوى', `${level} — ${progressBar(inLevel, MISSION_POINTS_PER_LEVEL)}`));
  lines.push(kv('نقاطك', `${formatNumber(u.points || 0)} ⭐ (الإجمالي: ${formatNumber(total)})`));
  lines.push(kv('الستريك', `🔥 ${formatNumber(streak)} يوم — مكافأة +${Math.min(streak, STREAK_MAX_BONUS_PERCENT)}%`));
  lines.push(kv('التقدم', scope === 'weekly'
    ? `${board.doneCount}/${board.missions.length} هذا الأسبوع`
    : `${board.doneCount}/${board.missions.length} اليوم`));
  lines.push(DIVIDER);
  for (const m of board.missions) lines.push(missionLine(m));
  if (Number(u.pointsMultiplierUntil || 0) > now) {
    lines.push(`⚡ مضاعف النقاط ×2 فعّال — باقي ${remaining(u.pointsMultiplierUntil - now)}`);
  }
  if (board.allClaimed) {
    lines.push(scope === 'weekly' ? '🎉 أكملت كل مهام الأسبوع!' : '🎉 أكملت كل مهام اليوم!');
  }

  const nav = scope === 'weekly'
    ? [
        { id: 'mission:daily', text: '📋 المهام اليومية' },
        { id: 'cmd:shop', text: '🛒 المتجر' },
        { id: 'cmd:myItems', text: '🎒 مقتنياتي' }
      ]
    : [
        { id: 'mission:weekly', text: '📅 المهام الأسبوعية' },
        { id: 'cmd:shop', text: '🛒 المتجر' },
        { id: 'cmd:myItems', text: '🎒 مقتنياتي' }
      ];
  const ready = board.missions.filter((m) => m.ready);
  const claimButtons = [];
  if (ready.length) {
    const room = Math.max(0, 10 - nav.length - 1);
    for (const m of ready.slice(0, room)) {
      claimButtons.push({ id: `mission:claim:${m.id}`, text: `استلام ${m.short}` });
    }
    if (ready.length > 1 || room === 0) {
      claimButtons.push({
        id: scope === 'weekly' ? 'mission:claimall:weekly' : 'mission:claimall',
        text: '🎁 استلام الكل'
      });
    }
  }
  const buttons = [...claimButtons, ...nav].slice(0, 10);
  const title = scope === 'weekly' ? '📋 المهام الأسبوعية' : '📋 المهام اليومية';
  return ctx.panel(title, lines, { buttons });
}

/** لوحة نتيجة استلام مهمة واحدة */
function singleClaimPanel(ctx, res) {
  const m = res.mission;
  const lines = [
    `${m.emoji} ${m.title}`,
    kv('المكافأة', `+${formatNumber(res.baseReward)} نقطة${res.streakBonus ? ` + ${formatNumber(res.streakBonus)} ستريك` : ''}`)
  ];
  if (res.completionBonus > 0) lines.push(kv('إكمال مهام اليوم', `+${formatNumber(res.completionBonus)} نقطة`));
  if (res.multiplierApplied) lines.push('⚡ مضاعف النقاط ×2 مطبّق');
  lines.push(kv('المُضاف فعليًا', `+${formatNumber(res.gained)} ⭐`));
  if (res.levelUps > 0) lines.push(`🎉 ترقّيت إلى المستوى ${res.level}! مكافأة الترقية +${formatNumber(res.levelBonus)} ⭐`);
  lines.push(DIVIDER, kv('رصيدك', `${formatNumber(res.points)} ⭐ — المستوى ${res.level}`));
  const backId = m.scope === 'weekly' ? 'mission:weekly' : 'mission:daily';
  return ctx.panel('🎁 استلام المكافأة', lines, {
    buttons: [
      { id: backId, text: '📋 المهام' },
      { id: 'cmd:shop', text: '🛒 المتجر' },
      { id: 'cmd:myItems', text: '🎒 مقتنياتي' }
    ]
  });
}

/** استلام مهمة واحدة */
async function handleClaim(ctx, missionId) {
  const economy = ctx.economy;
  const now = Number(ctx.now()) || Date.now();
  if (economy.touchMissionStreak) economy.touchMissionStreak(ctx.groupId, ctx.sender, now);
  const res = economy.claimMission(ctx.groupId, ctx.sender, missionId, now);
  if (res.ok) return singleClaimPanel(ctx, res);
  if (res.reason === 'not_done') {
    const m = res.mission;
    return ctx.panel('⏳ المهمة ما اكتملت', [
      `${m.emoji} ${m.title}`,
      progressBar(res.progress || 0, m.target),
      kv('المكافأة', `${formatNumber(m.reward)} ⭐`)
    ], {
      buttons: [
        { id: m.scope === 'weekly' ? 'mission:weekly' : 'mission:daily', text: '📋 رجوع للمهام' },
        { id: 'cmd:shop', text: '🛒 المتجر' }
      ]
    });
  }
  if (res.reason === 'already') {
    return ctx.panel('✅ مستلمة', ['استلمت مكافأة هذه المهمة بالفعل.'], {
      buttons: [{ id: 'mission:daily', text: '📋 المهام' }]
    });
  }
  return ctx.panel('❌ المهمة', ['ما لقيت هذه المهمة.'], {
    buttons: [{ id: 'mission:daily', text: '📋 المهام' }]
  });
}

/** استلام كل المهام الجاهزة في نطاق واحد */
async function handleClaimAll(ctx, scope) {
  const economy = ctx.economy;
  const now = Number(ctx.now()) || Date.now();
  if (economy.touchMissionStreak) economy.touchMissionStreak(ctx.groupId, ctx.sender, now);
  const res = economy.claimAllMissions(ctx.groupId, ctx.sender, scope, now);
  const backId = scope === 'weekly' ? 'mission:weekly' : 'mission:daily';
  if (!res.ok) {
    return ctx.panel('📋 المهام', ['ما فيه مهام جاهزة للاستلام الآن — كمّل مهمة وارجع.'], {
      buttons: [
        { id: backId, text: '📋 المهام' },
        { id: 'cmd:shop', text: '🛒 المتجر' }
      ]
    });
  }
  const lines = [
    `✅ استلمت ${formatNumber(res.count)} ${scope === 'weekly' ? 'مهام أسبوعية' : 'مهام يومية'}`,
    kv('المجموع', `+${formatNumber(res.totalGained)} نقطة ⭐`)
  ];
  if (res.totalStreakBonus > 0) lines.push(kv('مكافأة الستريك', `+${formatNumber(res.totalStreakBonus)}`));
  if (res.completionBonus > 0) lines.push(kv('إكمال مهام اليوم', `+${formatNumber(res.completionBonus)}`));
  if (res.multiplierApplied) lines.push('⚡ مضاعف النقاط ×2 مطبّق');
  if (res.levelUps > 0) lines.push(`🎉 ترقّيت إلى المستوى ${res.level}! مكافأة +${formatNumber(res.levelBonus)} ⭐`);
  lines.push(kv('رصيدك', `${formatNumber(res.points)} ⭐`));
  return ctx.panel('🎁 استلام المكافآت', lines, {
    buttons: [
      { id: backId, text: '📋 المهام' },
      { id: 'cmd:shop', text: '🛒 المتجر' },
      { id: 'cmd:myItems', text: '🎒 مقتنياتي' }
    ]
  });
}

/** الصفحة الرئيسية لمتجر النقاط */
async function openShopHome(ctx) {
  const economy = ctx.economy;
  const now = Number(ctx.now()) || Date.now();
  const u = economy.getUser(ctx.groupId, ctx.sender, { create: true });
  const level = Number(u.missionLevel || 1);
  const total = Number(u.totalPoints || 0);
  const inLevel = total % MISSION_POINTS_PER_LEVEL;
  const lines = [
    kv('نقاطك', `${formatNumber(u.points || 0)} ⭐`),
    kv('المستوى', `${level} — ${progressBar(inLevel, MISSION_POINTS_PER_LEVEL)}`),
    kv('الستريك', `🔥 ${formatNumber(Math.max(1, u.missionStreak || 1))} يوم`),
    kv('لقبك', u.title || 'بدون'),
    kv('المقتنيات', `${formatNumber(Object.keys(u.owned || {}).length)} صنف`)
  ];
  if ((u.vipUntil || 0) > now) lines.push(kv('VIP', `🌟 فعّال — باقي ${remaining(u.vipUntil - now)}`));
  if ((u.shieldUntil || 0) > now) lines.push(kv('الحماية', `🛡️ فعّالة — باقي ${remaining(u.shieldUntil - now)}`));
  if ((u.pointsMultiplierUntil || 0) > now) lines.push(kv('المضاعف', `⚡ ×2 — باقي ${remaining(u.pointsMultiplierUntil - now)}`));
  lines.push(DIVIDER, 'اختر قسمًا لعرض الأصناف والأسعار');
  return ctx.panel('🛒 متجر النقاط', lines, {
    buttons: [
      { id: 'pshop:titles', text: '🏷️ الألقاب' },
      { id: 'pshop:tools', text: '🧰 الأدوات' },
      { id: 'pshop:perks', text: '🌟 المزايا' },
      { id: 'cmd:myItems', text: '🎒 مقتنياتي' },
      { id: 'cmd:missions', text: '📋 المهام' }
    ]
  });
}

/** قائمة أصناف قسم من المتجر (اختيار الصف يشتري مباشرة عبر shop:<id>) */
async function openShopCategory(ctx, cat) {
  const economy = ctx.economy;
  const u = economy.getUser(ctx.groupId, ctx.sender, { create: true });
  const items = listPointShopItems(cat.id);
  const rows = items.map((item) => ({
    id: `shop:${item.id}`,
    title: `${item.emoji} ${item.name}`,
    description: `${formatNumber(item.price)} نقطة — ${item.description}`
  }));
  return ctx.panelList(
    `🛒 ${cat.emoji} ${cat.name}`,
    [
      `رصيدك: ${formatNumber(u.points || 0)} نقطة ⭐`,
      'اضغط على صنف لشرائه — أو اكتب .شراء <الاسم>',
      DIVIDER
    ],
    [{ title: cat.name, rows }],
    { buttonText: 'الأصناف', listTitle: 'متجر النقاط' }
  );
}

/** يحلل طلب «لقب مخصص» مع نص إضافي: .شراء لقب مخصص دزاي */
export function parseCustomTitleOrder(rest) {
  const raw = String(rest ?? '').trim();
  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length < 2) return null;
  const two = normalizeArabic(`${words[0]} ${words[1]}`);
  const targets = [normalizeArabic('لقب مخصص'), normalizeArabic('لقب_مخصص')];
  if (targets.includes(two)) {
    return { item: POINT_SHOP_ITEMS.p_title_custom, extra: words.slice(2).join(' ').trim() };
  }
  return null;
}

/** تنفيذ شراء صنف من متجر النقاط وخصم الثمن وتطبيق أثره */
export async function purchasePointItem(ctx, item, extra = '') {
  const economy = ctx.economy;
  const now = Number(ctx.now()) || Date.now();
  const u = economy.getUser(ctx.groupId, ctx.sender, { create: true });
  const balance = Number(u.points || 0);
  if (balance < item.price) {
    return ctx.panel('❌ نقاط غير كافية', [
      `${item.emoji} ${item.name} يحتاج ${formatNumber(item.price)} نقطة`,
      `معك ${formatNumber(balance)} نقطة ⭐`,
      'كمّل مهامك واجمع نقاطًا'
    ], {
      buttons: [
        { id: 'cmd:missions', text: '📋 المهام' },
        { id: `pshop:${item.category}`, text: '↩️ رجوع للمتجر' }
      ]
    });
  }
  if (item.kind === 'title' && u.title === item.titleText) {
    return ctx.panel('🏷️ عندك هذا اللقب', [`لقبك الحالي: ${u.title}`], {
      buttons: [
        { id: `pshop:${item.category}`, text: '↩️ رجوع للمتجر' },
        { id: 'cmd:myItems', text: '🎒 مقتنياتي' }
      ]
    });
  }

  economy.addPoints(ctx.groupId, ctx.sender, -item.price);
  const patch = {};
  let effectText = '';
  if (item.kind === 'title') {
    patch.title = item.titleText;
    effectText = `صار لقبك: ${item.titleText}`;
  } else if (item.kind === 'custom_title') {
    const title = sanitizeTitleText(extra);
    if (title && title.length >= 2) {
      patch.title = title;
      effectText = `صار لقبك المخصص: ${title}`;
    } else {
      patch.titleTokens = Number(u.titleTokens || 0) + 1;
      effectText = 'صارت عندك تذكرة لقب مخصص — اكتب .لقب <النص> لتحديده';
    }
  } else if (item.kind === 'shield') {
    patch.shieldUntil = Math.max(now, Number(u.shieldUntil || 0)) + (item.durationMs || 86400000);
    effectText = `🛡️ حمايتك فعّالة — باقي ${remaining(patch.shieldUntil - now)} (تمنع .سرقه)`;
  } else if (item.kind === 'multiplier') {
    patch.pointsMultiplierUntil = Math.max(now, Number(u.pointsMultiplierUntil || 0)) + (item.durationMs || 86400000);
    effectText = `⚡ مضاعف النقاط ×2 فعّال — باقي ${remaining(patch.pointsMultiplierUntil - now)}`;
  } else if (item.kind === 'vip') {
    patch.vipUntil = Math.max(now, Number(u.vipUntil || 0)) + (item.durationMs || 259200000);
    effectText = `🌟 صرت VIP — باقي ${remaining(patch.vipUntil - now)}`;
  } else if (item.kind === 'work_reset') {
    patch.lastWork = 0;
    effectText = '⏳ تجدّدت طاقة العمل — تقدر تكتب .عمل الحين';
  } else if (item.kind === 'cleanse') {
    patch.warns = 0;
    patch.warnsAt = 0;
    effectText = '🧹 انمسحت كل تحذيراتك';
  } else if (item.kind === 'color') {
    const c = pickShopColor(Math.random, u.color || '');
    patch.color = c.hex;
    patch.colorName = c.name;
    effectText = `🎨 رمز لونك صار: ${c.name} ${c.emoji} (${c.hex})`;
  } else if (item.kind === 'streak_freeze') {
    patch.streakFreeze = Number(u.streakFreeze || 0) + 1;
    effectText = `🧊 عندك ${patch.streakFreeze} تجميد ستريك — يحمي ستريكك يوم غياب`;
  } else if (item.kind === 'gift') {
    const g = rollPointGift(Math.random);
    if (g.kind === 'gold') {
      economy.addGold(ctx.groupId, ctx.sender, g.amount);
      effectText = `🎁 ربحت ${formatNumber(g.amount)} جولد 🪙`;
    } else if (g.kind === 'gems') {
      economy.addGems(ctx.groupId, ctx.sender, g.amount);
      effectText = `🎁 ربحت ${formatNumber(g.amount)} جوهرة 💎`;
    } else if (g.kind === 'xp') {
      economy.addXp(ctx.groupId, ctx.sender, g.amount);
      effectText = `🎁 ربحت ${formatNumber(g.amount)} نقطة خبرة ⭐`;
    } else {
      economy.addPoints(ctx.groupId, ctx.sender, g.amount);
      effectText = `🎁 ربحت ${formatNumber(g.amount)} نقطة تفاعل ⭐`;
    }
  }
  const owned = { ...(u.owned || {}) };
  owned[item.id] = (owned[item.id] || 0) + 1;
  patch.owned = owned;
  economy.setUser(ctx.groupId, ctx.sender, patch);
  try {
    economy.addMissionProgress?.(ctx.groupId, ctx.sender, 'purchases', 1, now);
  } catch {
    // تقدّم المهام تحسيني
  }
  const fresh = economy.getUser(ctx.groupId, ctx.sender);
  return ctx.panel('✅ تم الشراء', [
    `${item.emoji} ${item.name} — خصم ${formatNumber(item.price)} نقطة`,
    effectText,
    DIVIDER,
    kv('رصيدك', `${formatNumber(fresh.points || 0)} نقطة ⭐`)
  ], {
    buttons: [
      { id: `pshop:${item.category}`, text: '🛒 المتجر' },
      { id: 'cmd:myItems', text: '🎒 مقتنياتي' },
      { id: 'cmd:missions', text: '📋 المهام' }
    ]
  });
}

/** أسطر الأصناف المملوكة */
function ownedLines(u) {
  const entries = Object.entries(u.owned || {}).filter(([, n]) => Number(n) > 0);
  if (!entries.length) return ['ما عندك أصناف بعد — اشترِ من .متجر'];
  return entries.slice(0, 8).map(([id, n]) => {
    const item = POINT_SHOP_ITEMS[id];
    return `• ${item ? `${item.emoji} ${item.name}` : id} × ${formatNumber(n)}`;
  });
}

export const missionCommands = [
  {
    id: 'missions',
    name: 'مهام',
    aliases: ['مهمات', 'مهامي', 'مهمتي', 'missions', 'mission'],
    category: 'shop',
    description: 'مهامك اليومية والأسبوعية: تقدّم، مكافآت، مستوى وستريك',
    usage: '.مهام | .مهام اسبوعي',
    async run(ctx) {
      const raw = String(ctx.rest || '').trim();
      const args = raw ? raw.split(/\s+/).filter(Boolean) : [];
      const scope = scopeFromArgs(args);
      const head = normalizeArabic(args[0] || '');
      if (head === 'claimall' || head === normalizeArabic('استلام_الكل') || head === normalizeArabic('استلام الكل')) {
        return handleClaimAll(ctx, scope);
      }
      if (head === normalizeArabic('استلام') || head === normalizeArabic('استلم') || head === 'claim') {
        const second = args[1] || '';
        const secondNorm = normalizeArabic(second);
        if (!second || secondNorm === normalizeArabic('الكل') || secondNorm === 'all' || secondNorm === normalizeArabic('كل')) {
          return handleClaimAll(ctx, scope);
        }
        return handleClaim(ctx, second);
      }
      return openBoard(ctx, scope);
    }
  },
  {
    id: 'shop',
    name: 'متجر',
    aliases: ['المتجر', 'سوق', 'shop'],
    category: 'shop',
    description: 'متجر النقاط: ألقاب، أدوات، مزايا — اختر بالأزرار واشترِ',
    usage: '.متجر | .متجر ألقاب',
    async run(ctx) {
      if (!ctx.economy?.getUser) return ctx.reply('مخزن البيانات غير متاح.');
      const first = String(ctx.args?.[0] || ctx.rest || '').trim().split(/\s+/)[0] || '';
      const cat = findPointShopCategory(first);
      if (cat) return openShopCategory(ctx, cat);
      return openShopHome(ctx);
    }
  },
  {
    id: 'buy',
    name: 'شراء',
    aliases: ['اشتري', 'اشتر', 'buy'],
    category: 'shop',
    description: 'شراء صنف من متجر النقاط (لقب، VIP، حماية، مضاعف...)',
    usage: '.شراء لقب VIP | .شراء حماية',
    async run(ctx) {
      if (!ctx.economy?.getUser) return ctx.reply('مخزن البيانات غير متاح.');
      const rest = String(ctx.rest || '').trim();
      if (!rest) {
        return ctx.panel('🛒 الشراء', [
          'اكتب اسم الصنف بعد الأمر: .شراء لقب VIP',
          'أو اختر من المتجر بالأزرار'
        ], {
          buttons: [
            { id: 'cmd:shop', text: '🛒 المتجر' },
            { id: 'cmd:missions', text: '📋 المهام' }
          ]
        });
      }
      const custom = parseCustomTitleOrder(rest);
      if (custom) return purchasePointItem(ctx, custom.item, custom.extra);
      const item = findPointShopItem(rest);
      if (item) return purchasePointItem(ctx, item, '');
      // ما لقينا صنف نقاط → متجر الجولد القديم (درع/قهوة/شوكولاتة/صندوق غامض)
      if (legacyBuy?.run) return legacyBuy.run(ctx);
      return ctx.panel('🛒 شراء', ['ما لقيت هذا الصنف في المتجر.', 'اكتب .متجر لعرض الأصناف'], {
        buttons: [{ id: 'cmd:shop', text: '🛒 المتجر' }]
      });
    }
  },
  {
    id: 'myItems',
    name: 'مقتنياتي',
    aliases: ['مقتنيات', 'ممتلكاتي', 'items'],
    category: 'shop',
    description: 'رصيدك ومستواك ولقبك ومزاياك وأصنافك المملوكة',
    usage: '.مقتنياتي',
    async run(ctx) {
      if (!ctx.economy?.getUser) return ctx.reply('مخزن البيانات غير متاح.');
      const now = Number(ctx.now()) || Date.now();
      const economy = ctx.economy;
      if (economy.touchMissionStreak) economy.touchMissionStreak(ctx.groupId, ctx.sender, now);
      const u = economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const level = Number(u.missionLevel || 1);
      const total = Number(u.totalPoints || 0);
      const inLevel = total % MISSION_POINTS_PER_LEVEL;
      const lines = [
        kv('النقاط', `${formatNumber(u.points || 0)} ⭐ (الإجمالي: ${formatNumber(total)})`),
        kv('المستوى', `${level} — ${progressBar(inLevel, MISSION_POINTS_PER_LEVEL)}`),
        kv('اللقب', u.title || 'بدون'),
        kv('الستريك', `🔥 ${formatNumber(Math.max(1, u.missionStreak || 1))} يوم (الأفضل: ${formatNumber(u.bestMissionStreak || 1)})`)
      ];
      if ((u.vipUntil || 0) > now) lines.push(kv('VIP', `🌟 باقي ${remaining(u.vipUntil - now)}`));
      if ((u.shieldUntil || 0) > now) lines.push(kv('الحماية', `🛡️ باقي ${remaining(u.shieldUntil - now)}`));
      if ((u.pointsMultiplierUntil || 0) > now) lines.push(kv('المضاعف', `⚡ ×2 باقي ${remaining(u.pointsMultiplierUntil - now)}`));
      if (u.colorName || u.color) lines.push(kv('اللون', `${u.colorName || ''} ${u.color || ''}`.trim()));
      if ((u.titleTokens || 0) > 0) lines.push(kv('تذاكر لقب مخصص', `${formatNumber(u.titleTokens)} — اكتب .لقب <النص>`));
      if ((u.streakFreeze || 0) > 0) lines.push(kv('تجميد الستريك', `${formatNumber(u.streakFreeze)} متاحة`));
      lines.push(DIVIDER, '🧺 الأصناف:');
      lines.push(...ownedLines(u));
      return ctx.panel('🎒 مقتنياتي', lines, {
        buttons: [
          { id: 'cmd:shop', text: '🛒 المتجر' },
          { id: 'cmd:missions', text: '📋 المهام' },
          { id: 'cmd:profile', text: '👤 ملفي' }
        ]
      });
    }
  },
  {
    id: 'setTitle',
    name: 'لقب',
    aliases: ['لقبي', 'title'],
    category: 'shop',
    description: 'عيّن لقبك المخصص بعد شراء «لقب مخصص» من المتجر',
    usage: '.لقب دزاي',
    async run(ctx) {
      if (!ctx.economy?.getUser) return ctx.reply('مخزن البيانات غير متاح.');
      const economy = ctx.economy;
      const u = economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const rest = String(ctx.rest || '').trim();
      const tokens = Number(u.titleTokens || 0);
      if (!rest) {
        return ctx.panel('🏷️ لقبي', [
          kv('لقبك الحالي', u.title || 'بدون'),
          kv('تذاكر لقب مخصص', formatNumber(tokens)),
          DIVIDER,
          tokens > 0 ? 'اكتب .لقب <النص> لتحديد لقبك' : 'اشترِ «لقب مخصص» من المتجر لتكتب لقبك'
        ], {
          buttons: [
            { id: 'pshop:titles', text: '🏷️ الألقاب' },
            { id: 'cmd:shop', text: '🛒 المتجر' }
          ]
        });
      }
      const title = sanitizeTitleText(rest);
      if (title.length < 2) {
        return ctx.panel('🏷️ لقب', ['اللقب قصير جدًا — اكتب نصًا أوضح (حرفان على الأقل)'], {
          buttons: [{ id: 'cmd:shop', text: '🛒 المتجر' }]
        });
      }
      if (tokens < 1) {
        return ctx.panel('🔒 لقب مخصص', [
          'ما عندك تذكرة لقب مخصص.',
          'اشتريها من المتجر بنقاطك'
        ], {
          buttons: [
            { id: 'pshop:titles', text: '🏷️ لقب مخصص' },
            { id: 'cmd:shop', text: '🛒 المتجر' }
          ]
        });
      }
      economy.setUser(ctx.groupId, ctx.sender, { title, titleTokens: tokens - 1 });
      return ctx.panel('✅ تم تعيين اللقب', [
        kv('لقبك الآن', title),
        kv('تذاكر متبقية', formatNumber(tokens - 1))
      ], {
        buttons: [
          { id: 'cmd:myItems', text: '🎒 مقتنياتي' },
          { id: 'cmd:shop', text: '🛒 المتجر' }
        ]
      });
    }
  }
];

export { POINT_SHOP_CATEGORIES };
