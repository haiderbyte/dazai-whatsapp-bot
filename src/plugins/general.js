import { buildListContent } from '../lib/buttons.js';
import { formatNumber } from '../lib/text.js';

const CATEGORY_LABELS = {
  general: 'عام',
  economy: 'الألعاب والاقتصاد',
  ai: 'الذكاء الاصطناعي',
  admin: 'إدارة المجموعة'
};

const CATEGORY_DESCRIPTIONS = {
  economy: 'عمل، سرقة، هدايا، حماية، ترتيب',
  ai: 'دردشة، تلخيص، ترجمة، بحث، فوتوشوب، تفريغ صوت',
  admin: 'ترحيب، مكافحة روابط، كشف المحذوف، قفل، طرد',
  general: 'الأوامر الأساسية'
};

const SECTION_MAP = {
  economy: 'economy',
  ai: 'ai',
  admin: 'admin',
  general: 'general',
  العاب: 'economy',
  اقتصاد: 'economy',
  ذكاء: 'ai',
  ادوات: 'ai',
  ادارة: 'admin',
  عام: 'general'
};

export function mainMenuSections({ isGroup, isAdmin }) {
  const rows = [
    { id: 'menu:economy', title: 'الألعاب والاقتصاد', description: 'عمل، سرقة، هدايا، ترتيب' },
    { id: 'menu:ai', title: 'أدوات الذكاء', description: 'دردشة، تلخيص، ترجمة، فوتوشوب' }
  ];
  if (isGroup) {
    rows.push({
      id: 'menu:admin',
      title: 'إدارة المجموعة',
      description: isAdmin ? 'ترحيب، مكافحة روابط، كشف المحذوف' : 'للمشرفين فقط'
    });
  }
  rows.push({ id: 'cmd:help', title: 'المساعدة', description: 'شرح سريع وطريقة الاستخدام' });
  rows.push({ id: 'cmd:profile', title: 'ملفي', description: 'رصيدي ومستواي' });
  return [{ title: 'الأقسام', rows }];
}

export function categorySections(registry, category) {
  const cmds = registry.list.filter((c) => c.category === category && !c.hidden);
  const rows = cmds.slice(0, 10).map((c) => ({
    id: `cmd:${c.id}`,
    title: c.name,
    description: c.description
  }));
  return rows.length ? [{ title: CATEGORY_LABELS[category] || category, rows }] : [];
}

export const generalCommands = [
  {
    id: 'menu',
    name: 'قائمة',
    aliases: ['اوامر', 'القائمة', 'منيو', 'ابدأ'],
    category: 'general',
    description: 'القائمة الرئيسية بالأزرار',
    usage: '.قائمة',
    async run(ctx) {
      const sectionKey = ctx.rest ? SECTION_MAP[ctx.rest.trim().split(/\s+/)[0]] : null;
      if (sectionKey) {
        const sections = categorySections(ctx.registry, sectionKey);
        if (!sections.length) return ctx.reply('ما فيه أوامر في هذا القسم.');
        const body =
          sectionKey === 'admin' && !ctx.isAdmin
            ? 'أوامر الإدارة تظهر للمشرفين فقط.'
            : `اختر من قسم ${CATEGORY_LABELS[sectionKey]}`;
        return ctx.replyList({
          title: `${ctx.cfg.botName} — ${CATEGORY_LABELS[sectionKey]}`,
          body,
          footer: 'اضغط الزر لعرض الخيارات',
          buttonText: 'اختر',
          sections
        });
      }
      return ctx.replyList({
        title: `${ctx.cfg.botName} — القائمة`,
        body: 'اختر القسم اللي تبي',
        footer: `الأوامر تبدأ بـ ${ctx.cfg.prefixes[0]}`,
        buttonText: 'القائمة',
        sections: mainMenuSections({ isGroup: ctx.isGroup, isAdmin: ctx.isAdmin })
      });
    }
  },
  {
    id: 'help',
    name: 'مساعدة',
    aliases: ['مساعده', 'شرح', 'help'],
    category: 'general',
    description: 'شرح سريع للأوامر',
    usage: '.مساعدة',
    async run(ctx) {
      const p = ctx.cfg.prefixes[0];
      const lines = [
        `*${ctx.cfg.botName}* — أوامر سريعة`,
        '',
        'الألعاب: عمل، جريمه، سرقه، هديه، حمايه، رصيد، نقاط، ترتيب، تحويل',
        'الذكاء: ذكاء، تلخيص، ترجمه، بحث، تفريغ، فوتوشوب',
        'الإدارة: ترحيب، منع_الروابط، كشف_المحذوف، قفل، فتح، طرد',
        '',
        `مثال: ${p}عمل — ${p}ذكاء اكتب سؤال — ${p}فوتوشوب اجعله مبتسمًا (رد على صورة)`,
        `القائمة بالأزرار: ${p}قائمة`
      ];
      return ctx.reply(lines.join('\n'));
    }
  },
  {
    id: 'ping',
    name: 'سرعة',
    aliases: ['بينج', 'ping'],
    category: 'general',
    description: 'اختبار سرعة استجابة البوت',
    usage: '.سرعة',
    async run(ctx) {
      const ms = Date.now() - ctx.receivedAt;
      return ctx.reply(`الاستجابة خلال ${formatNumber(ms)} مللي ثانية`);
    }
  }
];

export { CATEGORY_LABELS, CATEGORY_DESCRIPTIONS };
