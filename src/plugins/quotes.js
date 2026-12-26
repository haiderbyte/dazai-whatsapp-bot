/**
 * ملف: src/plugins/quotes.js
 * الوظيفة: أمر «.قول» — عبارة قصيرة من دفتر دزاري (كلمات البوت نفسه، بلا نسبة
 *         لشخص حقيقي) مع زر «قول آخر». الإعجاب والتجاوب لاحقًا.
 * إضافة 1.10.7: «.اقتباس/.قول» يجرب /api/quote في Dazai API أولًا،
 *               وإذا غاب المفتاح أو فشل يرجع لعبارات دفتر دزاري المحلية.
 */

import { pickRandom } from '../lib/tools.js';
import { dazaiGetFor, hasDazaiKey, notifyMissingKey } from '../lib/dazai-api.js';

/** عبارات قصيرة من دفتر دزاري (كلمات البوت نفسه، بلا نسبة لشخص حقيقي) */
export const QUOTES = [
  'أحيانًا أفضل قرار هو أن تكتب الفكرة بدل ما تخلّيها تتلف في راسك.',
  'ما كل تأخير فشل، بعضه انتظار ذكي.',
  'اللي يبدأ صغيرًا ويكمل يوصل أبعد من اللي ينتظر البداية الكبيرة.',
  'خفّف الكلام، وزيد الإنصات.',
  'لو الصفحة بيضاء، اكتب سطرًا واحدًا فقط.',
  'الهدوء ليس فراغًا، بل مساحة تفكير.',
  'الخطأ اللي تعترف به يصير درسًا، واللي تخفيه يصير عادة.',
  'ما تنتظر مزاجًا كاملًا؛ ابدأ بالنص اللي عندك.',
  'أصعب شيء أن تقول «لا» بهدوء، وهو أنجح شيء أيضًا.',
  'اللي يعرف هدفه يمشي حتى في يوم سيئ، ولو خطوة.',
  'الجمال في البساطة، والبساطة تحتاج شغلًا كثيرًا.',
  'اسأل سؤالًا أفضل تحصل جوابًا أفضل.',
  'حوّل الحسد إلى دراسة: وش عنده أقدر أتعلم؟',
  'الراحة حق، بس لا تخليها عنوان كل يوم.',
  'اكتب اللي تخاف قوله؛ الورقة ما تحكم عليك.',
  'بكرة نطير، لكن اليوم نتعلم المشي بثبات.'
];

export const quoteCommands = [
  {
    id: 'quote',
    name: 'قول',
    aliases: ['اقتباس', 'حكمه', 'حكمة', 'عباره', 'عبارة', 'قول_اليوم', 'quote'],
    category: 'fun',
    description: 'اقتباس قصير (Dazai API أو من دفتر دزاري)',
    usage: '.قول',
    async run(ctx) {
      if (hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        const res = await dazaiGetFor(ctx, '/api/quote', {});
        if (res.ok && res.data?.text) {
          const lines = [String(res.data.text)];
          if (res.data.author) lines.push(`— ${res.data.author}`);
          return ctx.panel('📜 قول اليوم', lines, {
            footer: 'المصدر: Dazai API',
            buttons: [
              { id: 'cmd:quote', text: 'قول آخر' },
              { id: 'cmd:menu', text: 'القائمة' }
            ]
          });
        }
        ctx.logger?.warn?.({ err: res.error?.message }, 'فشل جلب اقتباس من Dazai API، نجرب المحلي');
      } else {
        await notifyMissingKey(ctx);
      }
      const line = pickRandom(QUOTES);
      return ctx.panel('📜 قول اليوم', [line], {
        footer: `من دفتر ${ctx.cfg.botName}`,
        buttons: [
          { id: 'cmd:quote', text: 'قول آخر' },
          { id: 'cmd:menu', text: 'القائمة' }
        ]
      });
    }
  }
];
