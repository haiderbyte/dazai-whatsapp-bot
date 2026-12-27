/**
 * ملف: src/plugins/quotes.js
 * الوظيفة: أمر «.قول» — عبارة قصيرة بالعربية من دفتر دزاري (كلمات البوت نفسه،
 *         بلا نسبة لشخص حقيقي) مع زر «قول آخر».
 * إضافة 1.10.7: «.اقتباس/.قول» يجرب /api/quote في Dazai API أولًا،
 *               وإذا غاب المفتاح أو فشل يرجع لعبارات دفتر دزاري المحلية.
 * إضافة 1.10.21: الاقتباس المعروض عربي فقط — إن رجع /api/quote إنجليزيًا
 *               يُترجم عبر /api/translate إلى العربية قبل العرض، وإن فشلت
 *               الترجمة أو لم تصر عربية نرجع لعبارات دفتر دزاري العربية.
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

const ARABIC_RE = /[\u0600-\u06FF]/;

/** هل النص فيه حروف عربية؟ (نستخدمه لضمان أن المعروض عربي فقط) */
export function isArabicText(text) {
  return typeof text === 'string' && ARABIC_RE.test(text);
}

/** يترجم نصًا إلى العربية عبر Dazai API، ويرجع النص فقط إن صار عربيًا فعلًا */
export async function translateToArabic(ctx, text) {
  const src = String(text || '').trim();
  if (!src) return null;
  if (isArabicText(src)) return src;
  const res = await dazaiGetFor(ctx, '/api/translate', { text: src, to: 'ar' });
  const out =
    res.ok && typeof res.data?.translatedText === 'string' ? res.data.translatedText.trim() : '';
  return isArabicText(out) ? out : null;
}

export const quoteCommands = [
  {
    id: 'quote',
    name: 'قول',
    aliases: ['اقتباس', 'حكمه', 'حكمة', 'عباره', 'عبارة', 'قول_اليوم', 'quote'],
    category: 'fun',
    description: 'اقتباس قصير بالعربية (Dazai API أو من دفتر دزاري)',
    usage: '.قول',
    async run(ctx) {
      const buttons = [
        { id: 'cmd:quote', text: 'قول آخر' },
        { id: 'cmd:menu', text: 'القائمة' }
      ];
      const localQuote = () =>
        ctx.panel('📜 قول اليوم', [pickRandom(QUOTES)], {
          footer: `من دفتر ${ctx.cfg.botName}`,
          buttons
        });

      if (hasDazaiKey(ctx.cfg, ctx.env || process.env)) {
        const res = await dazaiGetFor(ctx, '/api/quote', {});
        if (res.ok && res.data?.text) {
          const rawText = String(res.data.text).trim();
          const rawAuthor = res.data.author ? String(res.data.author).trim() : '';
          const arText = await translateToArabic(ctx, rawText);
          if (arText) {
            const lines = [arText];
            if (rawAuthor) {
              const arAuthor = await translateToArabic(ctx, rawAuthor);
              if (arAuthor) lines.push(`— ${arAuthor}`);
            }
            return ctx.panel('📜 قول اليوم', lines, {
              footer: 'المصدر: Dazai API',
              buttons
            });
          }
          ctx.logger?.warn?.({}, 'تعذّرت ترجمة الاقتباس إلى العربية، نعرض من دفتر دزاري');
        } else {
          ctx.logger?.warn?.({ err: res.error?.message }, 'فشل جلب اقتباس من Dazai API، نجرب المحلي');
        }
      } else {
        await notifyMissingKey(ctx);
      }
      return localQuote();
    }
  }
];
