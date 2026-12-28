/**
 * ملف: src/data/missions.js
 * الوظيفة: تعريف نظام المهام اليومية والأسبوعية ومتجر النقاط (ألقاب/أدوات/مزايا)
 *         مع ثوابت المستويات والستريك ودوال مساعدة. بيانات بلا حالة — الحفظ في economy.js.
 */

import { normalizeArabic } from '../lib/text.js';

/** نقاط الخبرة اللازمة لكل مستوى في نظام المهام، ومكافأة كل ترقية */
export const MISSION_POINTS_PER_LEVEL = 300;
export const MISSION_LEVEL_BONUS = 100;

/** مكافآت الستريك عند بلوغه أرقامًا معيّنة (نقاط إضافية تُمنح مرة لكل سلسلة) */
export const STREAK_MILESTONES = Object.freeze({
  3: 50,
  7: 150,
  14: 300,
  30: 700
});

/** أقصى نسبة مكافأة إضافية من الستريك (كل يوم +1% حتى 30%) */
export const STREAK_MAX_BONUS_PERCENT = 30;

/** مكافأة إكمال كل المهام اليومية: أساس + 10 نقاط لكل يوم ستريك (بحد أقصى 30) */
export const DAILY_COMPLETE_BONUS_BASE = 50;
export const DAILY_COMPLETE_BONUS_PER_STREAK = 10;

/** المهام اليومية — تتكرر كل يوم وتُصفَّر منتصف الليل بتوقيت عدن */
export const DAILY_MISSIONS = Object.freeze([
  {
    id: 'd_msgs20',
    scope: 'daily',
    emoji: '💬',
    title: 'أرسل 20 رسالة',
    short: '20 رسالة',
    metric: 'messages',
    target: 20,
    reward: 30
  },
  {
    id: 'd_cmds5',
    scope: 'daily',
    emoji: '⚡',
    title: 'استخدم 5 أوامر',
    short: '5 أوامر',
    metric: 'commands',
    target: 5,
    reward: 30
  },
  {
    id: 'd_games3',
    scope: 'daily',
    emoji: '🎮',
    title: 'العب 3 ألعاب',
    short: '3 ألعاب',
    metric: 'games',
    target: 3,
    reward: 35
  },
  {
    id: 'd_points50',
    scope: 'daily',
    emoji: '💎',
    title: 'اجمع 50 نقطة',
    short: '50 نقطة',
    metric: 'points',
    target: 50,
    reward: 25
  },
  {
    id: 'd_buy1',
    scope: 'daily',
    emoji: '🛒',
    title: 'اشترِ من المتجر',
    short: 'شراء',
    metric: 'purchases',
    target: 1,
    reward: 30
  },
  {
    id: 'd_daily',
    scope: 'daily',
    emoji: '📅',
    title: 'خذ جائزتك اليومية',
    short: 'اليومي',
    metric: 'daily',
    target: 1,
    reward: 20
  },
  {
    id: 'd_work2',
    scope: 'daily',
    emoji: '💼',
    title: 'اشتغل مرتين',
    short: 'عمل ×2',
    metric: 'work',
    target: 2,
    reward: 25
  },
  {
    id: 'd_msgs50',
    scope: 'daily',
    emoji: '📨',
    title: 'أرسل 50 رسالة',
    short: '50 رسالة',
    metric: 'messages',
    target: 50,
    reward: 70
  }
]);

/** المهام الأسبوعية — تُصفَّر بداية كل أسبوع (الاثنين بتوقيت عدن) */
export const WEEKLY_MISSIONS = Object.freeze([
  {
    id: 'w_msgs300',
    scope: 'weekly',
    emoji: '💬',
    title: 'أرسل 300 رسالة',
    short: '300 رسالة',
    metric: 'messages',
    target: 300,
    reward: 300
  },
  {
    id: 'w_cmds50',
    scope: 'weekly',
    emoji: '⚡',
    title: 'استخدم 50 أمرًا',
    short: '50 أمر',
    metric: 'commands',
    target: 50,
    reward: 250
  },
  {
    id: 'w_games20',
    scope: 'weekly',
    emoji: '🎮',
    title: 'العب 20 لعبة',
    short: '20 لعبة',
    metric: 'games',
    target: 20,
    reward: 250
  },
  {
    id: 'w_points500',
    scope: 'weekly',
    emoji: '💎',
    title: 'اجمع 500 نقطة',
    short: '500 نقطة',
    metric: 'points',
    target: 500,
    reward: 300
  },
  {
    id: 'w_buy5',
    scope: 'weekly',
    emoji: '🛒',
    title: 'اشترِ 5 مرات',
    short: '5 مشتريات',
    metric: 'purchases',
    target: 5,
    reward: 250
  },
  {
    id: 'w_streak7',
    scope: 'weekly',
    emoji: '🔥',
    title: 'حافظ على ستريك 7 أيام',
    short: 'ستريك 7',
    metric: 'streak',
    target: 7,
    reward: 400
  }
]);

export const ALL_MISSIONS = Object.freeze([...DAILY_MISSIONS, ...WEEKLY_MISSIONS]);

/** معرّفات أوامر الألعاب التي تُحتسب لمهمة «العب ألعابًا» */
export const GAME_COMMAND_IDS = Object.freeze([
  'rps',
  'quiz',
  'guess',
  'riddle',
  'math',
  'dice',
  'coin',
  'slot',
  'ttt',
  'choose',
  'fortune',
  'speed',
  'truefalse',
  'wyr'
]);

/** يبحث عن مهمة بمعرّفها */
export function findMission(id) {
  const key = String(id ?? '').trim();
  if (!key) return null;
  return ALL_MISSIONS.find((m) => m.id === key) || null;
}

/** يرجع قائمة مهام نطاق معيّن: daily أو weekly */
export function missionsForScope(scope) {
  return scope === 'weekly' ? WEEKLY_MISSIONS : DAILY_MISSIONS;
}

/** شريط تقدّم نصي مثل: ▰▰▰▱▱▱▱▱ 3/8 */
export function progressBar(current, target, width = 8) {
  const t = Math.max(1, Number(target) || 1);
  const c = Math.max(0, Math.min(t, Number(current) || 0));
  const w = Math.max(1, Number(width) || 8);
  const filled = Math.min(w, Math.round((c / t) * w));
  return `${'▰'.repeat(filled)}${'▱'.repeat(w - filled)} ${c}/${t}`;
}

/** أقسام متجر النقاط */
export const POINT_SHOP_CATEGORIES = Object.freeze([
  { id: 'titles', name: 'ألقاب', emoji: '🏷️', description: 'ألقاب دائمة تظهر مع اسمك' },
  { id: 'tools', name: 'أدوات', emoji: '🧰', description: 'حماية ومضاعفات وصناديق هدايا' },
  { id: 'perks', name: 'مزايا', emoji: '🌟', description: 'VIP، رمز لون، وتجميد ستريك' }
]);

/** عملة المتجر الجديد: نقاط التفاعل (u.points) */
export const POINT_CURRENCY = 'نقطة';

/**
 * أصناف متجر النقاط.
 * kind: title (لقب دائم) | custom_title (تذكرة لقب مخصص) | shield | multiplier |
 *       work_reset | cleanse | gift | vip | color | streak_freeze
 */
export const POINT_SHOP_ITEMS = Object.freeze({
  p_title_star: {
    id: 'p_title_star',
    category: 'titles',
    kind: 'title',
    emoji: '⭐',
    name: 'لقب نجم',
    price: 500,
    titleText: 'نجم ⭐',
    description: 'لقب دائم يظهر مع اسمك',
    names: ['نجم', 'لقب نجم', 'title_star']
  },
  p_title_vip: {
    id: 'p_title_vip',
    category: 'titles',
    kind: 'title',
    emoji: '👑',
    name: 'لقب VIP',
    price: 800,
    titleText: 'VIP 👑',
    description: 'لقب VIP دائم',
    names: ['لقب vip', 'لقب_vip', 'title_vip']
  },
  p_title_legend: {
    id: 'p_title_legend',
    category: 'titles',
    kind: 'title',
    emoji: '🔥',
    name: 'لقب أسطورة',
    price: 1200,
    titleText: 'أسطورة 🔥',
    description: 'لقب أسطورة دائم',
    names: ['أسطورة', 'اسطوره', 'لقب اسطوره', 'لقب أسطورة', 'title_legend']
  },
  p_title_king: {
    id: 'p_title_king',
    category: 'titles',
    kind: 'title',
    emoji: '👑',
    name: 'لقب الملك',
    price: 1800,
    titleText: 'الملك 👑',
    description: 'أرفع لقب دائم في المتجر',
    names: ['الملك', 'لقب الملك', 'ملكي', 'title_king']
  },
  p_title_custom: {
    id: 'p_title_custom',
    category: 'titles',
    kind: 'custom_title',
    emoji: '✍️',
    name: 'لقب مخصص',
    price: 600,
    description: 'تكتب لقبك بنفسك بأمر .لقب',
    names: ['لقب مخصص', 'لقب_مخصص', 'custom_title']
  },
  p_shield: {
    id: 'p_shield',
    category: 'tools',
    kind: 'shield',
    emoji: '🛡️',
    name: 'حماية من السرقة',
    price: 250,
    durationMs: 86400000,
    description: 'تمنع سرقتك بأمر .سرقه لمدة 24 ساعة',
    names: ['حماية', 'حمايه', 'حماية من السرقة', 'درع نقاط', 'shield_points']
  },
  p_multiplier: {
    id: 'p_multiplier',
    category: 'tools',
    kind: 'multiplier',
    emoji: '⚡',
    name: 'مضاعف نقاط ×2',
    price: 450,
    durationMs: 86400000,
    description: 'كل النقاط التي تكسبها تتضاعف 24 ساعة',
    names: ['مضاعف', 'مضاعف نقاط', 'مضاعف_نقاط', 'x2', 'multiplier']
  },
  p_work_reset: {
    id: 'p_work_reset',
    category: 'tools',
    kind: 'work_reset',
    emoji: '⏳',
    name: 'تجديد طاقة العمل',
    price: 150,
    description: 'يصفّر تباطؤ .عمل فتشغل مرة ثانية فورًا',
    names: ['تجديد طاقة', 'تجديد طاقه', 'تجديد طاقة العمل', 'طاقه', 'reset_work']
  },
  p_cleanse: {
    id: 'p_cleanse',
    category: 'tools',
    kind: 'cleanse',
    emoji: '🧹',
    name: 'مسح التحذيرات',
    price: 350,
    description: 'يحذف كل تحذيراتك في المجموعة',
    names: ['مسح التحذيرات', 'مسح تحذير', 'تنظيف التحذيرات', 'cleanse']
  },
  p_gift: {
    id: 'p_gift',
    category: 'tools',
    kind: 'gift',
    emoji: '🎁',
    name: 'صندوق هدايا',
    price: 200,
    description: 'يُفتح فورًا: جولد أو جواهر أو خبرة أو نقاط',
    names: ['صندوق هدايا', 'هديه', 'هدية', 'gift_box']
  },
  p_vip: {
    id: 'p_vip',
    category: 'perks',
    kind: 'vip',
    emoji: '🌟',
    name: 'عضوية VIP',
    price: 700,
    durationMs: 259200000,
    description: 'شارة VIP مؤقتة لمدة 3 أيام',
    names: ['vip', 'عضوية vip', 'عضويه vip', 'vip_مؤقت']
  },
  p_color: {
    id: 'p_color',
    category: 'perks',
    kind: 'color',
    emoji: '🎨',
    name: 'رمز لون',
    price: 300,
    description: 'لون يظهر في ملفك ومقتنياتك',
    names: ['رمز لون', 'لون', 'لوني', 'color']
  },
  p_streak_freeze: {
    id: 'p_streak_freeze',
    category: 'perks',
    kind: 'streak_freeze',
    emoji: '🧊',
    name: 'تجميد الستريك',
    price: 300,
    description: 'يحمي ستريكك من الانقطاع يومًا واحدًا',
    names: ['تجميد الستريك', 'تجميد', 'حفظ الستريك', 'streak_freeze']
  }
});

/** يرجع أصناف المتجر (قسمًا معيّنًا أو الكل) */
export function listPointShopItems(category = null) {
  const items = Object.values(POINT_SHOP_ITEMS);
  if (!category) return items;
  const cat = String(category);
  return items.filter((item) => item.category === cat);
}

/** يبحث عن صنف متجر النقاط بالمعرّف أو الاسم أو المرادفات (تطبيع عربي كامل) */
export function findPointShopItem(query) {
  const q = normalizeArabic(query);
  if (!q) return null;
  for (const item of Object.values(POINT_SHOP_ITEMS)) {
    if (normalizeArabic(item.id) === q) return item;
    if (normalizeArabic(item.name) === q) return item;
    if ((item.names || []).some((n) => normalizeArabic(n) === q)) return item;
  }
  return null;
}

/** يبحث عن قسم متجر بالمعرّف أو الاسم العربي */
export function findPointShopCategory(query) {
  const q = normalizeArabic(query);
  if (!q) return null;
  for (const cat of POINT_SHOP_CATEGORIES) {
    if (normalizeArabic(cat.id) === q || normalizeArabic(cat.name) === q) return cat;
  }
  return null;
}

/** ألوان متجر النقاط (رمز لون العضو) */
export const SHOP_COLORS = Object.freeze([
  { name: 'أحمر', hex: '#e74c3c', emoji: '🔴' },
  { name: 'أزرق', hex: '#3498db', emoji: '🔵' },
  { name: 'أخضر', hex: '#2ecc71', emoji: '🟢' },
  { name: 'ذهبي', hex: '#f1c40f', emoji: '🟡' },
  { name: 'بنفسجي', hex: '#9b59b6', emoji: '🟣' },
  { name: 'برتقالي', hex: '#e67e22', emoji: '🟠' },
  { name: 'وردي', hex: '#ff66b3', emoji: '🩷' },
  { name: 'فيروزي', hex: '#1abc9c', emoji: '🟢' }
]);

/** يختار لونًا عشوائيًا (مع تجنّب اللون الحالي إن أمكن) */
export function pickShopColor(rng = Math.random, excludeHex = '') {
  const pool = SHOP_COLORS.filter((c) => c.hex !== excludeHex);
  const list = pool.length ? pool : SHOP_COLORS;
  const i = Math.min(list.length - 1, Math.floor(rng() * list.length));
  return list[i];
}

/** يفتح صندوق الهدايا: نقاط أو جولد أو جواهر أو خبرة */
export function rollPointGift(rng = Math.random) {
  const r = rng();
  if (r < 0.35) return { kind: 'points', amount: 100 + Math.floor(rng() * 300) };
  if (r < 0.65) return { kind: 'gold', amount: 300 + Math.floor(rng() * 1200) };
  if (r < 0.85) return { kind: 'gems', amount: 2 + Math.floor(rng() * 7) };
  return { kind: 'xp', amount: 100 + Math.floor(rng() * 300) };
}
