/**
 * ملف: src/plugins/general.js
 * الوظيفة: الأوامر العامة: قائمة كل الأوامر الكاملة (.الأوامر/.قائمة) بأقسام
 *         وإيموجي وشرح مختصر، القوائم التفاعلية للأقسام، المساعدة، والسرعة.
 */

import { frame, errFrame, BRAND, DIVIDER, DEVELOPER } from '../lib/frames.js';
import { formatNumber } from '../lib/text.js';
import { formatUptime, formatTimeInfo } from '../lib/tools.js';
import { CATEGORY_EMOJIS, CATEGORY_ORDER, emojiForCommand } from '../data/command-meta.js';

/** أسماء الأقسام بالعربية */
export const CATEGORY_LABELS = {
  general: 'عام',
  fun: 'الألعاب والترفيه',
  economy: 'الاقتصاد',
  shop: 'المتجر واليومي',
  ai: 'الذكاء الاصطناعي',
  tools: 'الأدوات',
  admin: 'إدارة المجموعة',
  stickers: 'الملصقات',
  owner: 'تحكم المالك'
};

/** وصف مختصر لكل قسم */
export const CATEGORY_DESCRIPTIONS = {
  fun: 'حجر ورقة مقص، كويز، ألغاز، صراحة/جرأة',
  economy: 'عمل، جريمه، سرقه، هديه، حماية، ترتيب',
  shop: 'يومي، تعدين، متجر، شراء وبيع، جواهر',
  ai: 'دردشة، تلخيص، ترجمة، بحث، صوت، رسم وتعديل صور',
  tools: 'وقت، حاسبة، مورس، اسم عشوائي، معلومات',
  admin: 'ترحيب، منع روابط، كشف محذوف، طرد، ترقية',
  stickers: 'حفظ وإرسال الملصقات',
  owner: 'المطور، الإعدادات، الحظر والتحديث (للمالك فقط)',
  general: 'الأوامر الأساسية'
};

/** اختصار أسماء الأقسام المدخلة بالأمر إلى مفاتيحها */
const SECTION_MAP = {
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
  ادوات_ذكاء: 'ai',
  tools: 'tools',
  ادوات: 'tools',
  أدوات: 'tools',
  admin: 'admin',
  ادارة: 'admin',
  إدارة: 'admin',
  stickers: 'stickers',
  ملصقات: 'stickers',
  owner: 'owner',
  مالك: 'owner',
  عام: 'general',
  general: 'general'
};

/**
 * أقسام القائمة الرئيسية (أقل من 10 صفوف حسب حد واتساب).
 * قسم الإدارة يظهر للمجموعات فقط، وقسم المالك للمالك فقط.
 */
export function mainMenuSections({ isGroup, isAdmin, isOwner } = {}) {
  const rows = [
    { id: 'menu:fun', title: '🎮 الألعاب والترفيه', description: 'حجر ورقة مقص، كويز، ألغاز، صراحة/جرأة' },
    { id: 'menu:economy', title: '💰 الاقتصاد', description: 'عمل، سرقة، هدايا، حماية، ترتيب' },
    { id: 'menu:shop', title: '🛒 المتجر واليومي', description: 'يومي، تعدين، متجر، شراء وبيع' },
    { id: 'menu:ai', title: '🤖 الذكاء الاصطناعي', description: 'دردشة، تلخيص، ترجمة، فوتوشوب، رسم' },
    { id: 'menu:tools', title: '🧰 الأدوات', description: 'وقت، حاسبة، مورس، تحميل، معلومات' },
    { id: 'menu:stickers', title: '🖼️ الملصقات', description: 'حفظ وإرسال الملصقات' }
  ];
  if (isGroup && (isAdmin || isOwner)) {
    rows.push({
      id: 'menu:admin',
      title: '🛡️ إدارة المجموعة',
      description: isOwner ? 'ترحيب، منع روابط، طرد، ترقية، قفل' : 'للمشرفين فقط'
    });
  }
  if (isOwner) {
    rows.push({ id: 'menu:owner', title: '👑 تحكم المالك', description: 'المطور، الإعدادات، الحظر والتحديث' });
  }
  rows.push({ id: 'cmd:help', title: '📖 المساعدة', description: 'شرح سريع وطريقة الاستخدام' });
  rows.push({ id: 'cmd:profile', title: '👤 ملفي', description: 'رصيدي ومستواي' });
  return [{ title: 'الأقسام', rows: rows.slice(0, 10) }];
}

/**
 * يبني أقسام قائمة أمر معيّن (بحد 10 صفوف لكل قسم) وفق صلاحيات المستخدم.
 * يخفي الأوامر المخفية وأوامر المالك عن غير المالك وأوامر المجموعات في الخاص.
 */
export function categorySections(registry, category, { isOwner = false, isGroup = false } = {}) {
  const cmds = registry.list.filter((c) => {
    if (c.category !== category) return false;
    if (c.hidden) return false;
    if (c.ownerOnly && !isOwner) return false;
    if (c.groupOnly && !isGroup) return false;
    return true;
  });
  if (!cmds.length) return [];
  const chunks = [];
  for (let i = 0; i < cmds.length && i < 30; i += 10) {
    const slice = cmds.slice(i, i + 10);
    chunks.push({
      title: (CATEGORY_LABELS[category] || category) + (i > 0 ? ` (${i / 10 + 1})` : ''),
      rows: slice.map((c) => ({
        id: `cmd:${c.id}`,
        title: c.name.replace(/_/g, ' '),
        description: c.description
      }))
    });
  }
  return chunks;
}

/**
 * يبني قائمة الأوامر الكاملة (من الألف إلى الياء) مقسمة بأقسام، مع إيموجي
 * وشرح مختصر لكل أمر، مع احترام صلاحيات الطالب (أوامر المالك/الإدارة/المجموعات).
 * يرجع مصفوفة نصوص جاهزة للإرسال (تُقسَّم لأن حد الرسالة محدود).
 */
export function buildFullMenu(
  registry,
  {
    isOwner = false,
    isGroup = false,
    isAdmin = false,
    prefix = '.',
    maxLen = 2800,
    now = Date.now(),
    timezone = 'Asia/Aden',
    responseMs = 0,
    uptimeMs = 0,
    statusFor = null
  } = {}
) {
  const canAdmin = isOwner || (isGroup && isAdmin);
  const visible = registry.list.filter((c) => {
    if (c.hidden) return false;
    if (c.ownerOnly && !isOwner) return false;
    if (c.adminOnly && !canAdmin) return false;
    if (c.groupOnly && !isGroup) return false;
    return true;
  });

  const sectionEmojis = {
    general: '⚡',
    economy: '💰',
    shop: '🛒',
    fun: '🎮',
    ai: '🧠',
    tools: '🛠️',
    stickers: '🎨',
    admin: '🛡️',
    owner: '👑'
  };

  let timeStr = '';
  try {
    timeStr = formatTimeInfo(new Date(now), timezone).time;
  } catch {
    timeStr = new Date(now).toTimeString().slice(0, 5);
  }
  const ms = Math.max(0, Number(responseMs) || 0);
  const instantUptime = formatUptime(uptimeMs > 0 ? Date.now() - uptimeMs : now);
  const speedLabel = ms <= 250 ? 'فائقة ⚡' : ms <= 800 ? 'جيدة 🚀' : 'عادية';

  const lines = [
    '╭━━┃ 👑 ✦ *DAZAI ASSISTANT* ✦',
    '┃',
    '┃ 👋 أهلاً بك في Dazai',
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
    const emoji = sectionEmojis[category] || CATEGORY_EMOJIS[category] || '✦';
    const label = CATEGORY_LABELS[category] || category;
    lines.push(`╭─── ${emoji} 〖 *${label}* 〗 ───╮`);
    for (const c of cmds) {
      const name = String(c.name).replace(/_/g, ' ');
      const status = typeof statusFor === 'function' ? statusFor(c) : null;
      const dot = status === true ? ' 🟢' : status === false ? ' 🔴' : '';
      lines.push(`┃ ✦ \`${prefix}${name}\`${dot}`);
      lines.push(`┃ ➪ ${String(c.description || '').slice(0, 80)}`);
    }
    lines.push(`╰─── ${emoji} ───╯`);
  }
  lines.push('╭━━┃ 👑 ✦ المطوّر: محمد • haiderbyte ✦');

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

/** أوامر القسم العام: القائمة، المساعدة، السرعة */
export const generalCommands = [
  {
    id: 'menu',
    name: 'قائمة',
    aliases: ['اوامر', 'أوامر', 'الأوامر', 'الاوامر', 'قائمه_الأوامر', 'القائمة', 'منيو', 'ابدأ', 'menu', 'commands'],
    category: 'general',
    description: 'كل أوامر البوت كاملة بأقسام وإيموجي وشرح مختصر',
    usage: '.قائمة | .الأوامر | .قائمة ألعاب',
    async run(ctx) {
      const sectionKey = ctx.rest ? SECTION_MAP[ctx.rest.trim().split(/\s+/)[0]] : null;

      // بلا وسائط: قائمة الأوامر الكاملة (كل الأوامر) بالتصميم المطلوب
      if (!sectionKey) {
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
        const chunks = buildFullMenu(ctx.registry, {
          isOwner: ctx.isOwner,
          isGroup: ctx.isGroup,
          isAdmin: ctx.isAdmin,
          prefix: ctx.cfg.prefixes[0] || '.',
          now: ctx.now(),
          timezone: ctx.cfg.timezone || 'Asia/Aden',
          responseMs: Date.now() - ctx.receivedAt,
          uptimeMs: ctx.runtime?.startedAt ? Date.now() - ctx.runtime.startedAt : 0,
          statusFor
        });
        for (const chunk of chunks) {
          await ctx.reply(chunk);
        }
        return null;
      }

      // إن اختار المستخدم قسمًا: نعرض أوامره كقائمة تفاعلية
      if (sectionKey) {
        if (sectionKey === 'owner' && !ctx.isOwner) {
          return ctx.reply(errFrame('هذا القسم لمالك البوت فقط.', 'صلاحيات'));
        }
        if (sectionKey === 'admin' && !(ctx.isOwner || (ctx.isGroup && ctx.isAdmin))) {
          return ctx.reply(errFrame('قسم الإدارة يظهر للمالك/المشرفين فقط.', 'صلاحيات'));
        }
        const sections = categorySections(ctx.registry, sectionKey, {
          isOwner: ctx.isOwner,
          isGroup: ctx.isGroup
        });
        if (!sections.length) return ctx.reply(errFrame('ما فيه أوامر في هذا القسم.', 'القائمة'));
        return ctx.panelList(
          `${ctx.cfg.botName} — ${CATEGORY_LABELS[sectionKey]}`,
          [`اختر أمرًا من القسم`, `المطوّر: ${DEVELOPER.name} • ${DEVELOPER.handle}`],
          sections,
          { buttonText: 'اختر أمرًا' }
        );
      }
      return null;
    }
  },
  {
    id: 'help',
    name: 'مساعدة',
    aliases: ['مساعده', 'شرح', 'ساعدني', 'help'],
    category: 'general',
    description: 'شرح سريع للأقسام والأوامر',
    usage: '.مساعدة',
    async run(ctx) {
      const p = ctx.cfg.prefixes[0];
      const lines = [
        `المطوّر: ${DEVELOPER.name} (${DEVELOPER.handle})`,
        DIVIDER,
        `🎮 ألعاب: ${p}حجره حجر | ${p}كويز | ${p}لغز | ${p}صراحه | ${p}جرأه | ${p}نكته`,
        `💰 اقتصاد: ${p}عمل | ${p}جريمه | ${p}سرقه @عضو | ${p}هديه | ${p}حمايه | ${p}ترتيب`,
        `🛒 متجر: ${p}يومي | ${p}تعدين | ${p}متجر | ${p}شراء درع | ${p}بيع قهوه | ${p}جواهر`,
        `🤖 ذكاء: ${p}ذكاء سؤال | ${p}تلخيص | ${p}ترجمه | ${p}بحث | ${p}تفريغ | ${p}فوتوشوب | ${p}رسم | ${p}صوت`,
        `🧰 أدوات: ${p}وقت | ${p}حاسبه 2*(3+4) | ${p}مورس | ${p}تحميل رابط | ${p}اسم_عشوائي | ${p}معلومات`,
        `🖼️ ملصقات: ${p}حفظ_ملصق اسم (رد على ملصق) | ${p}ملصق اسم | ${p}ملصقات`,
        `🛡️ مجموعة: ${p}ترحيب | ${p}منع_الروابط | ${p}كشف_المحذوف | ${p}ترقيه | ${p}طرد`,
        DIVIDER,
        `قائمة كل الأوامر: ${p}الأوامر أو ${p}قائمة`
      ];
      if (ctx.isOwner) {
        lines.push(`👑 مالك: ${p}المطور | ${p}اعدادات | ${p}تحديث | ${p}سمح | ${p}حظر | ${p}المحظورين`);
      }
      return ctx.panel(`مساعدة ${ctx.cfg.botName}`, lines, {
        buttons: [
          { id: 'cmd:menu', text: 'كل الأوامر' },
          { id: 'cmd:profile', text: 'ملفي' }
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
        `الحالة: ${ctx.runtime?.connected ? 'متصل ✅' : 'غير متصل ❌'}`,
        `البوت: ${ctx.cfg.botName}`,
        `مدة التشغيل: ${up}`,
        `الذكاء: ${ctx.cfg.ai?.enabled ? 'مفعّل ✅' : 'متوقف ❌'}`
      ]);
    }
  },
  {
    id: 'ping',
    name: 'سرعة',
    aliases: ['بينج', 'تسريع', 'تسريع_البوت', 'سرعه', 'ping'],
    category: 'general',
    description: 'اختبار سرعة استجابة البوت ووقت تشغيله',
    usage: '.سرعة',
    async run(ctx) {
      const ms = Date.now() - ctx.receivedAt;
      const up = formatUptime(ctx.runtime?.startedAt);
      return ctx.panel('⚡ سرعة الاستجابة', [
        `الاستجابة: ${formatNumber(ms)} مللي ثانية`,
        `مدة التشغيل: ${up}`,
        `المطوّر: ${BRAND}`
      ]);
    }
  }
];

export { formatNumber };
