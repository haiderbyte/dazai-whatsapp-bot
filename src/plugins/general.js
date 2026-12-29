/**
 * ملف: src/plugins/general.js
 * الوظيفة: الأوامر العامة: قائمة الأوامر (تفاعلية بأزرار وقوائم + نص كامل)،
 *         المساعدة، السرعة، الاتصال، إعادة آخر رسالة، رقمي (تشخيص المعرّف)،
 *         و«الجديد» (ملخّص الإصدار الحالي).
 *
 * شكل القائمة: رأس DAZAI ASSISTANT + أقسام بأطر + كل أمر بسطر ✦ وتحته ➪ شرح.
 */

import {
  frame,
  errFrame,
  okFrame,
  BRAND,
  DIVIDER,
  DEVELOPER,
  ORN,
  banner,
  sectionBar,
  sectionEnd
} from '../lib/frames.js';
import { formatNumber, jidUser, normalizeArabic, truncate } from '../lib/text.js';
import { formatUptime, formatTimeInfo } from '../lib/tools.js';
import { canonicalPhone, maskPhone } from '../lib/permissions.js';
import { CATEGORY_EMOJIS, CATEGORY_ORDER, emojiForCommand } from '../data/command-meta.js';
import {
  FALLBACK_MENU_IMAGE_URL,
  loadMenuImage,
  resolveMenuImagePath,
  resolveMenuImageUrl
} from '../lib/menu-image.js';

/** أسماء الأقسام بالعربية (تُستخدم في القوائم والوثائق) */
export const CATEGORY_LABELS = {
  general: 'عام',
  fun: 'الألعاب',
  economy: 'الاقتصاد',
  shop: 'المتجر',
  ai: 'الذكاء',
  tools: 'الأدوات',
  admin: 'المجموعات',
  member: 'أوامر الأعضاء',
  stickers: 'الصور والملصقات',
  owner: 'التحكم'
};

/** وصف مختصر لكل قسم */
export const CATEGORY_DESCRIPTIONS = {
  fun: 'حجر ورقة مقص، كويز، ألغاز، صراحة/جرأة، قول',
  economy: 'عمل، جريمه، سرقه، هديه، حمايه، ترتيب',
  shop: 'يومي، تعدين، متجر، شراء وبيع، جواهر',
  ai: 'دردشة، تلخيص، ترجمة، بحث، صوت، رسم وتعديل صور',
  tools: 'وقت، حاسبة، مورس، معلومات',
  admin: 'ترحيب، منع روابط، كشف محذوف، طرد، ترقية',
  member: 'حب، توافق، نسبة، حروف، برج، أذكار، نصيحة، توب، ستريك، شارات',
  stickers: 'حفظ وإرسال الصور والملصقات وفتح «العرض مرة واحدة»',
  owner: 'المطور، الإعدادات، الحظر، الشخصية والتحديث (للمالك فقط)',
  general: 'الأوامر الأساسية والقائمة'
};

/** اختصار أسماء الأقسام المدخلة بالأمر إلى مفاتيحها */
export const SECTION_MAP = {
  fun: 'fun',
  العاب: 'fun',
  ألعاب: 'fun',
  ترفيه: 'fun',
  economy: 'economy',
  اقتصاد: 'economy',
  shop: 'shop',
  متجر: 'shop',
  daily: 'shop',
  ai: 'ai',
  ذكاء: 'ai',
  ذكاء_اصطناعي: 'ai',
  ادوات_ذكاء: 'ai',
  tools: 'tools',
  ادوات: 'tools',
  أدوات: 'tools',
  admin: 'admin',
  member: 'member',
  اعضاء: 'member',
  الأعضاء: 'member',
  اوامر_الاعضاء: 'member',
  ادارة: 'admin',
  إدارة: 'admin',
  مجموعات: 'admin',
  المجموعات: 'admin',
  stickers: 'stickers',
  ملصقات: 'stickers',
  owner: 'owner',
  مالك: 'owner',
  تحكم: 'owner',
  التحكم: 'owner',
  عام: 'general',
  general: 'general'
};

/** ترتيب الأقسام في القائمة الرئيسية (كما يراه المستخدم) */
// 1.10.27 (طلب المالك): كل الأوامر تظهر في قوائم الأقسام — أُضيف قسم «عام» للقائمة الرئيسية،
// وقسم admin صار من زر «أوامر المجموعات» (قسم المشرفين) مع member حتى لا تتجاوز القائمة 10 صفوف.
export const MENU_CATEGORIES = ['general', 'ai', 'economy', 'fun', 'shop', 'stickers', 'tools', 'owner'];

/** عدد صفوف صفحة واحدة في قائمة قسم (واتساب يسمح بـ10 صفوف للقائمة) */
export const CATEGORY_PAGE_SIZE = 8;

/** إيموجي أقسام القائمة (الرأس النصي وتعليق الصورة) */
export const SECTION_EMOJIS = {
  general: '⚡',
  economy: '💰',
  shop: '🛒',
  fun: '🎮',
  ai: '🧠',
  tools: '🛠️',
  stickers: '🎨',
  admin: '🛡️',
  member: '👥',
  owner: '👑'
};

/** الأوامر السريعة في القائمة الرئيسية */
const QUICK_ROWS = [
  { id: 'menu:text', title: '📋 كل الأوامر', description: 'كل أوامر البوت في نص واحد', hint: '.الأوامر نص' },
  { id: 'cmd:profile', title: '👤 ملفي', description: 'رصيدك ومستواك', hint: '.ملفي' },
  { id: 'cmd:help', title: '📖 المساعدة', description: 'شرح سريع للأوامر', hint: '.مساعدة' }
];

/** أقسام القائمة الرئيسية: الأقسام + سريع (بحد 10 صفوف) */
export function mainMenuSections({ isGroup = false, isAdmin = false, isOwner = false } = {}) {
  const rows = [];
  for (const key of MENU_CATEGORIES) {
    if (key === 'owner' && !isOwner) continue;
    if (key === 'admin' && !(isGroup && (isAdmin || isOwner))) continue;
    rows.push({
      id: `menu:${key}`,
      title: `${CATEGORY_EMOJIS[key] || ORN.star} ${CATEGORY_LABELS[key] || key}`,
      description: CATEGORY_DESCRIPTIONS[key] || '',
      hint: `.قائمة ${CATEGORY_LABELS[key] || key}`
    });
  }
  // 1.10.13: زر «أوامر المجموعات» بقسمين منفصلين: للمشرفين وللأعضاء العاديين
  // 1.10.27: يظهر في المجموعات فقط (في الخاص يكفي قسم «عام» وأمر .قروب/اوامر المجموعات)
  if (isGroup) {
    rows.push({
      id: 'menu:gmenu',
      title: '👥 أوامر المجموعات',
      description: 'قسم للمشرفين وقسم للأعضاء العاديين',
      hint: '.اوامر المجموعات'
    });
  }
  const budget = Math.max(0, 10 - rows.length);
  const quick = QUICK_ROWS.slice(0, budget);
  const sections = [];
  if (rows.length) sections.push({ title: '〖 الأقسام 〗', rows: rows.slice(0, 10) });
  if (quick.length) sections.push({ title: '〖 سريع 〗', rows: quick });
  return sections;
}

/**
 * أوامر المجموعات المنفصلة:
 *   - للمشرفين: كل أوامر قسم admin المحمية (adminOnly/ownerOnly).
 *   - للأعضاء العاديين: الأوامر المخصصة للمجموعات والمتاحة لأي عضو
 *     (groupOnly وبلا adminOnly/ownerOnly مثل .سرقه .ترتيب .مشرفين).
 */
export const GROUP_LABELS = {
  group_admin: 'أوامر المشرفين',
  group_member: 'أوامر الأعضاء'
};

export function groupAdminCommands(registry) {
  return sortCommands(
    registry.list.filter((c) => !c.hidden && c.category === 'admin' && (c.adminOnly || c.ownerOnly))
  );
}

export function groupMemberCommands(registry) {
  return sortCommands(
    registry.list.filter(
      (c) => !c.hidden && !c.adminOnly && !c.ownerOnly && (c.groupOnly || c.category === 'member')
    )
  );
}

export function groupCommandsFor(registry, category) {
  return category === 'group_admin' ? groupAdminCommands(registry) : groupMemberCommands(registry);
}

/** أقسام قائمة قسم من أقسام المجموعات مع ترقيم الصفحات وزر الرجوع */
export function groupCategorySections(registry, category, { page = 1, prefix = '.' } = {}) {
  const cmds = groupCommandsFor(registry, category);
  if (!cmds.length) return [];
  const totalPages = Math.max(1, Math.ceil(cmds.length / CATEGORY_PAGE_SIZE));
  const current = Math.min(Math.max(1, Number(page) || 1), totalPages);
  const slice = cmds.slice((current - 1) * CATEGORY_PAGE_SIZE, current * CATEGORY_PAGE_SIZE);
  const label = GROUP_LABELS[category] || category;
  const key = category === 'group_admin' ? 'gadmin' : 'gmember';
  const sections = [
    {
      title: `〖 ${label}${totalPages > 1 ? ` ${current}/${totalPages}` : ''} 〗`,
      rows: slice.map((c) => ({
        id: `cmd:${c.id}`,
        title: (() => { const inv = String(c.name).replace(/_/g, ' '); return `${emojiForCommand(c)} ${inv} — ${prefix}${inv}`; })(),
        description: c.description,
        hint: `${prefix}${String(c.name).replace(/_/g, ' ')}`
      }))
    }
  ];
  const nav = [];
  if (totalPages > 1 && current < totalPages) {
    nav.push({
      id: `menu:${key}:${current + 1}`,
      title: '➪ المزيد',
      description: `صفحة ${current + 1} من ${totalPages}`,
      hint: `${prefix}اوامر المجموعات`
    });
  }
  nav.push({
    id: 'menu:gmenu',
    title: '⌂ أوامر المجموعات',
    description: 'رجوع لقسمي المشرفين والأعضاء',
    hint: `${prefix}اوامر المجموعات`
  });
  sections.push({ title: '〖 تنقّل 〗', rows: nav });
  return sections;
}

/** بديل نصي لقسم من أقسام أوامر المجموعات */
export function buildGroupCategoryText(registry, category, { prefix = '.' } = {}) {
  const cmds = groupCommandsFor(registry, category);
  const label = GROUP_LABELS[category] || category;
  if (!cmds.length) return frame(`👥 ${label}`, ['ما فيه أوامر في هذا القسم.']);
  const lines = [sectionBar(`👥 ${label}`)];
  for (const c of cmds) {
    lines.push(`${ORN.bar} ${ORN.star} ${String(c.name).replace(/_/g, ' ')} — \`${prefix}${String(c.name).replace(/_/g, ' ')}\``);
    lines.push(`${ORN.bar}  ${ORN.arrow} ${String(c.description || '').slice(0, 90)}`);
  }
  lines.push(sectionEnd(`${cmds.length} أوامر`));
  return lines.join('\n');
}

/** أقسام قائمة «أوامر المجموعات» الرئيسية: قسم المشرفين وقسم الأعضاء */
export function groupMenuSections(prefix = '.') {
  return [
    {
      title: '〖 أقسام المجموعة 〗',
      rows: [
        {
          id: 'menu:gadmin',
          title: '🛡️ أوامر المشرفين',
          description: 'ترحيب، منع روابط، طرد، ترقية، تحذير، قفل، منشن',
          hint: `${prefix}اوامر المجموعات مشرفين`
        },
        {
          id: 'menu:gmember',
          title: '👥 أوامر الأعضاء',
          description: 'حب، توافق، نسبة، أذكار، توب، ستريك، شارات وأوامر ترفيه للأعضاء',
          hint: `${prefix}اوامر المجموعات اعضاء`
        }
      ]
    }
  ];
}

/** الترتيب الأبجدي للأوامر داخل القسم (يوحّد شكل القائمة ويرتّبها) */
export function sortCommands(commands = []) {
  return [...commands].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ar'));
}

/** الأوامر الظاهرة لمستخدم معيّن حسب صلاحياته */
export function visibleCommands(registry, { isOwner = false, isGroup = false, isAdmin = false } = {}) {
  const canAdmin = isOwner || (isGroup && isAdmin);
  const visible = registry.list.filter((c) => {
    if (c.hidden) return false;
    if (c.ownerOnly && !isOwner) return false;
    if (c.adminOnly && !canAdmin) return false;
    if (c.groupOnly && !isGroup) return false;
    return true;
  });
  return sortCommands(visible);
}

/**
 * يبني أقسام قائمة قسم معيّن مع ترقيم الصفحات وزر الرجوع.
 * @param {object} registry سجل الأوامر
 * @param {string} category مفتاح القسم
 * @param {{ isOwner?: boolean, isGroup?: boolean, isAdmin?: boolean, page?: number, prefix?: string }} [opts]
 */
export function categorySections(registry, category, { isOwner = false, isGroup = false, isAdmin = false, page = 1, prefix = '.' } = {}) {
  const cmds = visibleCommands(registry, { isOwner, isGroup, isAdmin }).filter((c) => c.category === category);
  if (!cmds.length) return [];
  const totalPages = Math.max(1, Math.ceil(cmds.length / CATEGORY_PAGE_SIZE));
  const current = Math.min(Math.max(1, Number(page) || 1), totalPages);
  const slice = cmds.slice((current - 1) * CATEGORY_PAGE_SIZE, current * CATEGORY_PAGE_SIZE);
  const label = CATEGORY_LABELS[category] || category;
  const sections = [
    {
      title: `〖 ${label}${totalPages > 1 ? ` ${current}/${totalPages}` : ''} 〗`,
      rows: slice.map((c) => ({
        id: `cmd:${c.id}`,
        title: (() => { const inv = String(c.name).replace(/_/g, ' '); return `${emojiForCommand(c)} ${inv} — ${prefix}${inv}`; })(),
        description: c.description,
        hint: `${prefix}${String(c.name).replace(/_/g, ' ')}`
      }))
    }
  ];
  const nav = [];
  if (totalPages > 1 && current < totalPages) {
    nav.push({
      id: `menu:${category}:${current + 1}`,
      title: '➪ المزيد',
      description: `صفحة ${current + 1} من ${totalPages}`,
      hint: `${prefix}قائمة ${label}`
    });
  }
  nav.push({ id: 'menu:home', title: '⌂ الأقسام', description: 'رجوع لقائمة الأقسام', hint: `${prefix}قائمة` });
  sections.push({ title: '〖 تنقّل 〗', rows: nav });
  return sections;
}

/** نص قسم كامل (بديل إذا فشلت القائمة التفاعلية) */
export function buildCategoryText(registry, category, { isOwner = false, isGroup = false, isAdmin = false, prefix = '.' } = {}) {
  const cmds = visibleCommands(registry, { isOwner, isGroup, isAdmin }).filter((c) => c.category === category);
  const emoji = CATEGORY_EMOJIS[category] || ORN.star;
  const label = CATEGORY_LABELS[category] || category;
  if (!cmds.length) return frame(`${emoji} ${label}`, ['ما فيه أوامر في هذا القسم.']);
  const lines = [sectionBar(`${emoji} ${label}`)];
  for (const c of cmds) {
    lines.push(`${ORN.bar} ${ORN.star} ${String(c.name).replace(/_/g, ' ')} — \`${prefix}${String(c.name).replace(/_/g, ' ')}\``);
    lines.push(`${ORN.bar}  ${ORN.arrow} ${String(c.description || '').slice(0, 90)}`);
  }
  lines.push(sectionEnd(`${cmds.length} أوامر`));
  lines.push(`${ORN.bar} ${ORN.diamond} القائمة كاملة: ${prefix}الأوامر نص`);
  return lines.join('\n');
}

/** يجمع معلومات الرأس (التوقيت، السرعة، عدد الأوامر) */
function menuStats(registry, { isOwner, isGroup, isAdmin, now, timezone, responseMs, uptimeMs }) {
  let timeStr = '';
  try {
    timeStr = formatTimeInfo(new Date(now), timezone).time;
  } catch {
    timeStr = new Date(now).toTimeString().slice(0, 5);
  }
  const ms = Math.max(0, Number(responseMs) || 0);
  const instantUptime = formatUptime(uptimeMs > 0 ? Date.now() - uptimeMs : now);
  const speedLabel = ms <= 250 ? 'فائقة ⚡' : ms <= 800 ? 'جيدة 🚀' : 'عادية';
  const visible = visibleCommands(registry, { isOwner, isGroup, isAdmin });
  const categories = new Set(visible.map((c) => c.category));
  return { timeStr, ms, instantUptime, speedLabel, visible, categories };
}

/**
 * يبني نص رأس القائمة التفاعلية (رأس DAZAI ASSISTANT + معلومات سريعة)
 */
export function buildMenuHeader(registry, opts = {}) {
  const { timeStr, ms, instantUptime, speedLabel, visible, categories } = menuStats(registry, {
    isOwner: false,
    isGroup: false,
    isAdmin: false,
    now: Date.now(),
    timezone: 'Asia/Aden',
    ...opts
  });
  const info = [
    `🕒 التوقيت: ${timeStr}`,
    `⚡ الاستجابة: ${formatNumber(ms)} مللي ثانية (${speedLabel})`,
    `⏱️ التشغيل: ${instantUptime}`,
    `📋 الأوامر: ${formatNumber(visible.length)} في ${formatNumber(categories.size)} أقسام`
  ];
  const lines = banner(opts.botName || 'دزاري', info);
  const bottom = lines.pop();
  lines.push(`${ORN.bar}`);
  lines.push(`${ORN.bar} ${ORN.diamond} اختر قسمًا من القائمة بالأسفل ↓`);
  lines.push(`${ORN.bar} ${ORN.diamond} النص الكامل: ${opts.prefix || '.'}الأوامر نص`);
  lines.push(bottom);
  return lines.join('\n');
}

/**
 * نص مختصر لقائمة الأوامر يُرسل كتعليق على صورة رأس القائمة (رسالة واحدة:
 * الصورة + النص)، ضمن حد واتساب للتعليق (~1024 حرفًا). يشمل رأس DAZAI
 * ASSISTANT فقط: الترحيب والتوقيت والسرعة وعدد الأوامر، بلا سرد للأقسام أو الأوامر
 * (الأزرار هي وسيلة التنقل).
 */
export function buildMenuCaption(
  registry,
  {
    isOwner = false,
    isGroup = false,
    isAdmin = false,
    botName = 'دزاري',
    now = Date.now(),
    timezone = 'Asia/Aden',
    responseMs = 0,
    uptimeMs = 0,
    maxLen = 1000
  } = {}
) {
  const visible = visibleCommands(registry, { isOwner, isGroup, isAdmin });
  const { timeStr, ms, speedLabel } = menuStats(registry, {
    isOwner,
    isGroup,
    isAdmin,
    now,
    timezone,
    responseMs,
    uptimeMs
  });

  const header = [
    '╭━━┃ 👑 ✦ *DAZAI ASSISTANT* ✦',
    `┃ 👋 أهلاً بك في ${botName}`,
    `┃ 🕒 التوقيت: ${timeStr}`,
    `┃ ⚡ الاستجابة: ${formatNumber(ms)} مللي ثانية (${speedLabel})`,
    `┃ 📋 الأوامر: ${formatNumber(visible.length)}`,
    '╰━━━━━━━━━━━━━━━━━━╮'
  ];
  return truncate(header.join('\n'), maxLen);
}

/** كابشن مختصر للصورة لو فشل الإرسال التفاعلية (رسالة واحدة بلا أسرار) */
export function buildMenuFallbackCaption(registry, opts = {}) {
  const { prefix = '.', botName = 'دزاري', now = Date.now(), timezone = 'Asia/Aden', responseMs = 0 } = opts;
  const visible = visibleCommands(registry, opts);
  const { timeStr, ms, speedLabel } = menuStats(registry, { ...opts, now, timezone, responseMs });
  return [
    '╭━━┃ 👑 ✦ *DAZAI ASSISTANT* ✦',
    `┃ 👋 أهلاً بك في ${botName}`,
    `┃ 🕒 التوقيت: ${timeStr}`,
    `┃ ⚡ الاستجابة: ${formatNumber(ms)} مللي ثانية (${speedLabel})`,
    `┃ 📋 الأوامر: ${formatNumber(visible.length)}`,
    '╰━━━━━━━━━━━━━━━━━━╮',
    `${ORN.bar} ${ORN.diamond} اكتب ${prefix}قائمة لفتح الأزرار`
  ].join('\n');
}

/**
 * يبني قائمة الأوامر الكاملة (نص) مقسمة بأقسام، مع إيموجي وشرح مختصر لكل أمر،
 * مع احترام صلاحيات الطالب. ترجع مصفوفة نصوص جاهزة للإرسال.
 */
export function buildFullMenu(
  registry,
  {
    isOwner = false,
    isGroup = false,
    isAdmin = false,
    prefix = '.',
    botName = 'دزاري',
    maxLen = 2800,
    now = Date.now(),
    timezone = 'Asia/Aden',
    responseMs = 0,
    uptimeMs = 0,
    statusFor = null
  } = {}
) {
  const canAdmin = isOwner || (isGroup && isAdmin);
  const visible = sortCommands(registry.list.filter((c) => {
    if (c.hidden) return false;
    if (c.ownerOnly && !isOwner) return false;
    if (c.adminOnly && !canAdmin) return false;
    if (c.groupOnly && !isGroup) return false;
    return true;
  }));

  const { timeStr, ms, instantUptime, speedLabel } = menuStats(registry, {
    isOwner,
    isGroup,
    isAdmin,
    now,
    timezone,
    responseMs,
    uptimeMs
  });

  const lines = [
    '╭━━┃ 👑 ✦ *DAZAI ASSISTANT* ✦',
    '┃',
    '┃ 👋 أهلاً بك في ' + botName,
    `┃ 🕒 التوقيت: ${timeStr}`,
    `┃ ⏱️ وقت التشغيل: ${instantUptime}`,
    `┃ ⚡ وقت الاستجابة: ${formatNumber(ms)} مللي ثانية`,
    `┃ 🚀 سرعة الاستجابة: ${speedLabel}`,
    `┃ 📋 عدد الأوامر: ${formatNumber(visible.length)}`,
    '╰━━━━━━━━━━━━━━━━━━╮'
  ];

  for (const category of CATEGORY_ORDER) {
    const cmds = visible.filter((c) => c.category === category);
    if (!cmds.length) continue;
    const emoji = SECTION_EMOJIS[category] || CATEGORY_EMOJIS[category] || ORN.star;
    const label = CATEGORY_LABELS[category] || category;
    lines.push(`╭─── ${emoji} 〖 *${label}* 〗 ───╮`);
    for (const c of cmds) {
      const name = String(c.name).replace(/_/g, ' ');
      const status = typeof statusFor === 'function' ? statusFor(c) : null;
      const dot = status === true ? ' 🟢' : status === false ? ' 🔴' : '';
      lines.push(`┃ ${ORN.star} \`${prefix}${name}\`${dot}`);
      lines.push(`┃  ${ORN.arrow} ${String(c.description || '').slice(0, 80)}`);
    }
    lines.push(`╰─── ${emoji} ───╯`);
  }
  lines.push(`╭━━┃ 👑 ${ORN.star} المطوّر: ${BRAND} ${ORN.star}`);

  const chunks = [];
  let cur = [];
  let len = 0;
  for (const line of lines) {
    if (len + line.length + 1 > maxLen && cur.length) {
      chunks.push(cur.join('\n'));
      cur = [];
      len = 0;
    }
    cur.push(line);
    len += line.length + 1;
  }
  if (cur.length) chunks.push(cur.join('\n'));
  return chunks;
}

/** يقرأ وسيط أمر القائمة: قسم؟ صفحة؟ نص كامل؟ */
export function parseMenuArg(rest) {
  const raw = String(rest ?? '').trim();
  if (!raw) return { mode: 'home', category: null, page: 1 };
  const first = raw.split(/\s+/)[0];
  const normalized = normalizeArabic(first);
  if (['نص', 'كامل', 'كامله', 'text', 'all'].includes(normalized)) return { mode: 'text', category: null, page: 1 };
  const [keyPart, pagePart] = first.split(':');
  const page = Number(pagePart) || 1;
  const asciiKey = String(first).toLowerCase();
  const asciiPart = String(keyPart || '').toLowerCase();
  if (['gmenu', 'group', 'groupmenu'].includes(asciiKey)) return { mode: 'groupHome', category: null, page: 1 };
  if (['gadmin', 'group_admin'].includes(asciiKey) || ['gadmin', 'group_admin'].includes(asciiPart)) {
    return { mode: 'groupCategory', category: 'group_admin', page };
  }
  if (['gmember', 'group_member'].includes(asciiKey) || ['gmember', 'group_member'].includes(asciiPart)) {
    return { mode: 'groupCategory', category: 'group_member', page };
  }
  if (['مشرفين', 'المشرفين', 'اداره'].includes(normalized)) {
    return { mode: 'groupCategory', category: 'group_admin', page: 1 };
  }
  if (['اعضاء', 'الاعضاء', 'عضو'].includes(normalized)) {
    return { mode: 'groupCategory', category: 'group_member', page: 1 };
  }
  const category = SECTION_MAP[first] || SECTION_MAP[keyPart] || SECTION_MAP[normalized] || null;
  if (!category) return { mode: 'home', category: null, page: 1 };
  return { mode: 'category', category, page };
}

/** إيموجي مميز لأمر (يُستخدم في القوائم) */
export { emojiForCommand };

export const generalCommands = [
  {
    id: 'menu',
    name: 'قائمة',
    aliases: ['اوامر', 'أوامر', 'الأوامر', 'الاوامر', 'قائمه_الأوامر', 'القائمه', 'منيو', 'ابدأ', 'menu', 'commands'],
    category: 'general',
    description: 'قائمة الأوامر: صورة دزاري والأزرار في رسالة واحدة (أو النص الكامل)',
    usage: '.قائمة | .قائمة ألعاب | .قائمة نص',
    async run(ctx) {
      const groupSettings = ctx.isGroup && ctx.groups ? ctx.groups.get(ctx.jid) : null;
      const accessState = ctx.access?.get?.() || null;
      const statusFor = (c) => {
        switch (c.id) {
          case 'welcome':
            return Boolean(groupSettings?.welcome);
          case 'antilink':
            return Boolean(groupSettings?.antilink);
          case 'revealDeleted':
            return Boolean(groupSettings?.revealDeleted);
          case 'muteGroups':
            return Boolean(accessState?.muteGroups);
          case 'statusReact':
            return Boolean(ctx.cfg.statusReact);
          case 'readMode':
            return Boolean(ctx.cfg.readReceipts);
          default:
            return null;
        }
      };
      const prefix = ctx.cfg.prefixes[0] || '.';
      const perms = { isOwner: ctx.isOwner, isGroup: ctx.isGroup, isAdmin: ctx.isAdmin };
      const parsed = parseMenuArg(ctx.rest);
      const stats = {
        ...perms,
        botName: ctx.cfg.botName,
        prefix,
        now: ctx.now(),
        timezone: ctx.cfg.timezone || 'Asia/Aden',
        responseMs: Date.now() - ctx.receivedAt,
        uptimeMs: ctx.runtime?.startedAt ? Date.now() - ctx.runtime.startedAt : 0
      };

      const fullText = () => buildFullMenu(ctx.registry, { ...stats, statusFor });

      // نص كامل صريحًا: .قائمة نص — النص الكامل فقط، الرأس مرة واحدة
      if (parsed.mode === 'text') {
        for (const chunk of fullText()) await ctx.reply(chunk);
        return null;
      }

      // قائمة «أوامر المجموعات» بقسمين: للمشرفين وللأعضاء
      if (parsed.mode === 'groupHome') {
        const adminCount = groupAdminCommands(ctx.registry).length;
        const memberCount = groupMemberCommands(ctx.registry).length;
        const body = [
          '👥 أوامر المجموعات',
          `${ORN.diamond} اختر القسم: للمشرفين (${formatNumber(adminCount)} أمرًا) أو للأعضاء العاديين (${formatNumber(memberCount)} أمرًا).`
        ].join('\n');
        return ctx.replyMenuList(
          {
            title: 'أوامر المجموعات',
            body,
            buttonText: 'اختر القسم',
            footer: ctx.cfg.botName,
            sections: groupMenuSections(prefix)
          },
          [
            '👥 أوامر المجموعات',
            `🛡️ أوامر المشرفين (${adminCount}): ${prefix}اوامر المجموعات مشرفين`,
            `👥 أوامر الأعضاء (${memberCount}): ${prefix}اوامر المجموعات اعضاء`
          ].join('\n')
        );
      }

      if (parsed.mode === 'groupCategory' && parsed.category) {
        const sections = groupCategorySections(ctx.registry, parsed.category, { page: parsed.page, prefix });
        if (!sections.length) {
          return ctx.reply(errFrame('ما فيه أوامر في هذا القسم.', 'أوامر المجموعات'));
        }
        const label = GROUP_LABELS[parsed.category] || parsed.category;
        const text = buildGroupCategoryText(ctx.registry, parsed.category, { prefix });
        return ctx.replyMenuList(
          {
            title: label,
            body: `👥 ${label}\n${ORN.diamond} اضغط أمرًا لتنفيذه مباشرة`,
            buttonText: 'اختر أمرًا',
            footer: `${ctx.cfg.botName} • ${Number(parsed.page) > 1 ? `صفحة ${parsed.page}` : 'أوامر المجموعات'}`,
            sections
          },
          text
        );
      }

      // قسم محدّد: قائمة تفاعلية بأوامر القسم + بديل نصي
      if (parsed.mode === 'category' && parsed.category) {
        if (parsed.category === 'owner' && !ctx.isOwner) {
          return ctx.reply(errFrame('هذا القسم لمالك البوت فقط.', 'صلاحيات'));
        }
        if (parsed.category === 'admin' && !(ctx.isOwner || (ctx.isGroup && ctx.isAdmin))) {
          return ctx.reply(errFrame('قسم المجموعات يظهر للمالك/المشرفين فقط.', 'صلاحيات'));
        }
        const sections = categorySections(ctx.registry, parsed.category, { ...perms, page: parsed.page, prefix });
        if (!sections.length) return ctx.reply(errFrame('ما فيه أوامر في هذا القسم.', 'القائمة'));
        const text = buildCategoryText(ctx.registry, parsed.category, { ...perms, prefix });
        return ctx.replyMenuList(
          {
            title: `${CATEGORY_LABELS[parsed.category]}`,
            body: `${CATEGORY_EMOJIS[parsed.category] || ORN.star} ${CATEGORY_LABELS[parsed.category]}\n${CATEGORY_DESCRIPTIONS[parsed.category] || ''}\n${ORN.diamond} اضغط أمرًا لتنفيذه مباشرة`,
            buttonText: 'اختر أمرًا',
            footer: `${ctx.cfg.botName} • ${Number(parsed.page) > 1 ? `صفحة ${parsed.page}` : 'الأوامر'}`,
            sections
          },
          text
        );
      }

      // القائمة الرئيسية: رسالة واحدة — صورة + نص مختصر + أزرار
      const sections = mainMenuSections(perms);
      const buttons = sections
        .flatMap((sec) => sec.rows || [])
        .map((row) => ({ id: row.id, text: row.title }))
        .slice(0, 10);
      const caption = buildMenuCaption(ctx.registry, stats);
      const image = loadMenuImage(ctx.cfg);
      const hostedUrl = resolveMenuImageUrl(ctx.cfg);
      let imageBuffer = null;
      let imageUrl = null;
      // في المجموعات: صورة المجموعة أولًا، وإلا الصورة الافتراضية للقائمة (assets/menu.jpg)
      const groupUrl =
        ctx.isGroup && typeof ctx.groupPictureUrl === 'function' ? await ctx.groupPictureUrl() : '';
      if (groupUrl) {
        imageUrl = groupUrl;
      } else if (image) {
        if (image.source === 'url' && hostedUrl) imageUrl = hostedUrl;
        else imageBuffer = image.buffer;
      } else if (resolveMenuImagePath(ctx.cfg)) {
        imageUrl = hostedUrl || FALLBACK_MENU_IMAGE_URL;
      }
      return ctx.outbound.sendMenuInteractive(
        ctx.jid,
        {
          imageBuffer,
          imageMimetype: image?.mimetype || 'image/jpeg',
          imageUrl,
          body: caption,
          footer: ctx.cfg.botName,
          buttons,
          fallbackCaption: buildMenuFallbackCaption(ctx.registry, stats)
        },
        { quoted: ctx.msg }
      );
    }
  },
  {
    id: 'groupMenu',
    name: 'قروب',
    aliases: ['اوامر_المجموعات', 'اوامر المجموعات', 'اوامر_المجموعه', 'اوامر_المجموعة', 'اوامر_القروب'],
    category: 'general',
    description: 'أوامر المجموعات: قسم للمشرفين وقسم للأعضاء العاديين مع شرح كل أمر',
    usage: '.اوامر المجموعات | .اوامر المجموعات مشرفين | .اوامر المجموعات اعضاء',
    async run(ctx) {
      const prefix = ctx.cfg.prefixes[0] || '.';
      const words = String(ctx.rest ?? '').trim().split(/\s+/).filter(Boolean).map((w) => normalizeArabic(w));
      const parsed = parseMenuArg(ctx.rest);
      const showAdmin = parsed.category === 'group_admin' || words.includes('مشرفين') || words.includes('المشرفين');
      const showMember =
        parsed.category === 'group_member' || words.includes('اعضاء') || words.includes('الاعضاء');

      if (showAdmin || showMember) {
        const category = showAdmin ? 'group_admin' : 'group_member';
        const sections = groupCategorySections(ctx.registry, category, { prefix });
        if (!sections.length) return ctx.reply(errFrame('ما فيه أوامر في هذا القسم.', 'أوامر المجموعات'));
        const label = GROUP_LABELS[category];
        const text = buildGroupCategoryText(ctx.registry, category, { prefix });
        return ctx.replyMenuList(
          {
            title: label,
            body: `👥 ${label}\n${ORN.diamond} اضغط أمرًا لتنفيذه مباشرة`,
            buttonText: 'اختر أمرًا',
            footer: ctx.cfg.botName,
            sections
          },
          text
        );
      }

      const adminCount = groupAdminCommands(ctx.registry).length;
      const memberCount = groupMemberCommands(ctx.registry).length;
      const body = [
        '👥 أوامر المجموعات',
        `${ORN.diamond} للمشرفين: ${formatNumber(adminCount)} أمرًا`,
        `${ORN.diamond} للأعضاء العاديين: ${formatNumber(memberCount)} أمرًا`,
        `${ORN.diamond} اختر القسم من القائمة`
      ].join('\n');
      return ctx.replyMenuList(
        {
          title: 'أوامر المجموعات',
          body,
          buttonText: 'اختر القسم',
          footer: ctx.cfg.botName,
          sections: groupMenuSections(prefix)
        },
        [
          '👥 أوامر المجموعات',
          `🛡️ أوامر المشرفين (${adminCount}): ${prefix}اوامر المجموعات مشرفين`,
          `👥 أوامر الأعضاء (${memberCount}): ${prefix}اوامر المجموعات اعضاء`
        ].join('\n')
      );
    }
  },
  {
    id: 'help',
    name: 'مساعدة',
    aliases: ['مساعدة', 'شرح', 'ساعدني', 'help'],
    category: 'general',
    description: 'شرح سريع للأقسام والأوامر',
    usage: '.مساعدة',
    async run(ctx) {
      const p = ctx.cfg.prefixes[0];
      const lines = [
        `${ORN.star} المطوّر: ${BRAND}`,
        DIVIDER,
        `${ORN.star} 🎮 ألعاب: ${p}حجره | ${p}كويز | ${p}لغز | ${p}صراحه | ${p}قول`,
        `${ORN.star} 💰 اقتصاد: ${p}عمل | ${p}جريمه | ${p}سرقه @عضو | ${p}هديه | ${p}حمايه | ${p}ترتيب`,
        `${ORN.star} 🛒 متجر: ${p}يومي | ${p}تعدين | ${p}متجر | ${p}شراء درع | ${p}بيع قهوه`,
        `${ORN.star} 🤖 ذكاء: ${p}ذكاء سؤال | ${p}تلخيص | ${p}ترجمه | ${p}بحث | ${p}تفريغ | ${p}فوتوشوب | ${p}رسم`,
        `${ORN.star} 🧰 أدوات: ${p}وقت | ${p}حاسبه 2*(3+4) | ${p}تحميل رابط | ${p}رقمي | ${p}إعادة`,
        `${ORN.star} 🖼️ ملصقات: ${p}حفظ_ملصق اسم (رد على ملصق) | ${p}ملصق اسم`,
        `${ORN.star} 🛡️ مجموعة: ${p}ترحيب | ${p}منع_الروابط | ${p}كشف_المحذوف | ${p}ترقيه | ${p}طرد`,
        DIVIDER,
        `${ORN.star} القائمة التفاعلية: ${p}قائمة — والنص الكامل: ${p}الأوامر نص`
      ];
      if (ctx.isOwner) {
        lines.push(`${ORN.star} 👑 مالك: ${p}المطور | ${p}اعدادات | ${p}شخصيه | ${p}تحديث | ${p}سمح | ${p}حظر`);
      }
      return ctx.panel(`📖 مساعدة ${ctx.cfg.botName}`, lines, {
        buttons: [
          { id: 'cmd:menu', text: '📋 القائمة' },
          { id: 'cmd:profile', text: '📋 ملفي' },
          { id: 'cmd:quote', text: '📋 قول' }
        ]
      });
    }
  },
  {
    id: 'connected',
    name: 'متصل',
    aliases: ['اتصال', 'حالة_الاتصال', 'online', 'status'],
    category: 'general',
    description: 'حالة اتصال البوت ووقت تشغيله',
    usage: '.متصل',
    async run(ctx) {
      const up = formatUptime(ctx.runtime?.startedAt);
      return ctx.panel('📡 حالة الاتصال', [
        `${ORN.star} الحالة: ${ctx.runtime?.connected ? 'متصل ✅' : 'غير متصل ❌'}`,
        `${ORN.star} البوت: ${ctx.cfg.botName}`,
        `${ORN.star} مدة التشغيل: ${up}`,
        `${ORN.star} الذكاء: ${ctx.cfg.ai?.enabled ? 'مفعّل ✅' : 'متوقف ❌'}`
      ], {
        buttons: [
          { id: 'cmd:ping', text: '📋 السرعة' },
          { id: 'cmd:menu', text: '📋 القائمة' }
        ]
      });
    }
  },
  {
    id: 'ping',
    name: 'سرعة',
    aliases: ['بينج', 'تسريع', 'تسريع_البوت', 'سرعة', 'ping'],
    category: 'general',
    description: 'اختبار سرعة استجابة البوت ووقت تشغيله',
    usage: '.سرعة',
    async run(ctx) {
      const ms = Date.now() - ctx.receivedAt;
      const up = formatUptime(ctx.runtime?.startedAt);
      return ctx.panel('⚡ سرعة الاستجابة', [
        `${ORN.star} الاستجابة: ${formatNumber(ms)} مللي ثانية`,
        `${ORN.star} مدة التشغيل: ${up}`,
        `${ORN.star} النسخة: ${ctx.cfg.version || '1.6.0'}`
      ]);
    }
  },
  {
    id: 'again',
    name: 'إعادة',
    aliases: ['اعد', 'أعد', 'كرر', 'عيد', 'again', 'repeat'],
    category: 'general',
    description: 'يعيد آخر رسالة أرسلها البوت في هذه المحادثة',
    usage: '.إعادة',
    async run(ctx) {
      const last = ctx.outbound?.getLastText?.(ctx.jid);
      if (!last) return ctx.reply(errFrame('ما فيه رسالة سابقة أعيدها في هذه المحادثة.', 'إعادة'));
      return ctx.outbound.sendText(ctx.jid, last, { quoted: ctx.msg });
    }
  },
  {
    id: 'mynumber',
    name: 'رقمي',
    aliases: ['معرفي', 'ايدي', 'الأيدي', 'myid', 'jid', 'myjid'],
    category: 'general',
    description: 'يعرض معرّفك ورقمك كما يقرأه البوت (للتشخيص)',
    usage: '.رقمي',
    async run(ctx) {
      const user = jidUser(ctx.sender);
      const phone = canonicalPhone(user);
      const isLid = /@lid$/i.test(String(ctx.sender));
      const lines = [
        `${ORN.star} المعرّف: ${ctx.sender}`,
        `${ORN.star} الجزء الرقمي: ${user || '—'}`,
        `${ORN.star} رقم الهاتف: ${phone ? `+${phone}` : 'غير متاح'}`,
        `${ORN.star} نوع المعرّف: ${isLid ? 'LID (واتساب متعدد الأجهزة)' : 'رقم واتساب عادي'}`,
        `${ORN.star} المحادثة: ${ctx.isGroup ? 'مجموعة' : 'خاصة'}`,
        `${ORN.star} مالك البوت: ${ctx.ownerCheck?.isOwner ? 'نعم ✅' : 'لا'}`
      ];
      if (ctx.ownerCheck?.owners?.length) {
        lines.push(`${ORN.star} المالكون المضبوطون: ${ctx.ownerCheck.owners.map((o) => maskPhone(o)).join(' | ')}`);
      }
      return ctx.panel('📱 رقمي', lines, {
        buttons: [
          { id: 'cmd:developer', text: '📋 المطور' },
          { id: 'cmd:profile', text: '📋 ملفي' }
        ]
      });
    }
  },
  {
    id: 'whatsnew',
    name: 'جديد',
    aliases: ['الجديد', 'مميزات', 'وش_الجديد', 'whatsnew', 'changelog'],
    category: 'general',
    description: 'ملخّص ميزات الإصدار الحالي',
    usage: '.جديد',
    async run(ctx) {
      const lines = [
        `${ORN.star} النسخة: ${ctx.cfg.version || '1.10.15'}`,
        DIVIDER,
        `${ORN.star} إصلاح تعرّف البوت على صلاحيته كمشرف في المجموعة مع معرّفات LID (id/lid/phoneNumber)`,
        `${ORN.star} Resolver موحّد للأعضاء: يحوّل @lid إلى رقم الهاتف ويعرض الاسم بدل رقم LID في النقاط والرصيد والألعاب والتحذيرات والإدارة والمنشن`,
        `${ORN.star} .منشن و.مخفي بالكود الجديد (p.id في الإشارات والنص، والوسائط مع المخفي)`,
        `${ORN.star} .معلومات_المجموعه والقائمة الرئيسية في المجموعات بصورتها، وإن ما فيه صورة تُرسل صورة القائمة الافتراضية`,
        `${ORN.star} .شوف يفتح «عرض مرة واحدة» (صورة/فيديو/صوت) بفكّ الأغلفة ثم تنزيل مباشر، مع الالتقاط احتياطًا`,
        `${ORN.star} زر «👥 أوامر المجموعات» في القائمة: قسم للمشرفين وقسم للأعضاء العاديين`,
        `${ORN.star} أمر .اوامر المجموعات [مشرفين|اعضاء] مع شرح كل أمر`,
        `${ORN.star} إصلاح .منشن و.مخفي و.معلومات_المجموعه للإشارات بمعرّفات LID (منشن 40 عضوًا في كل رسالة)`,
        `${ORN.star} .اوامر المطور: كل أوامر المالك/المطوّر للمالك فقط`,
        `${ORN.star} .المطور يرسل بطاقة جهة اتصال (vCard) باسم دزاري ورقم +967778668253`,
        `${ORN.star} قائمة الأزرار فيها زر «كل الأوامر» للنص الكامل بضغطة`,
        `${ORN.star} .شوف يفتح صورة/فيديو «عرض مرة واحدة» ويرسلها عادية تبقى للأبد`,
        `${ORN.star} حفظ الصور: .احفظ اسم ثم .صورة اسم، و.صوري للقائمة`,
        `${ORN.star} حفظ تلقائي لـ«العرض مرة واحدة» بإعداد .اعدادات حفظ_العرض_مره_واحده`,
        `${ORN.star} صورة دزاري مع النص المختصر والأزرار في رسالة واحدة بأول .قائمة`,
        `${ORN.star} أوامر جديدة: .اذان .طقس .توقيت .صورته .ثنائي .جيتهوب`,
        `${ORN.star} ترتيب الأوامر داخل كل قسم أبجديًا وصياغة موحّدة`,
        `${ORN.star} زخرفة موحّدة لكل الردود (╭─╮┃╰─╯ ✦ ❖ ┇)`,
        `${ORN.star} كشف المالك بكل صيغ الرقم ومعرّفات LID`
      ];
      return ctx.panel('🆕 ما الجديد', lines, {
        buttons: [
          { id: 'cmd:menu', text: '📋 القائمة' },
          { id: 'cmd:developer', text: '📋 المطور' }
        ]
      });
    }
  }
];

export { formatNumber, okFrame, DEVELOPER };
