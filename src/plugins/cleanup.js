/**
 * ملف: src/plugins/cleanup.js
 * الوظيفة: أمر «.تنظيف» (1.10.24، للمالك فقط) — يحذف الملفات المؤقتة
 *         (session/tmp، tmp/، ذاكرة التحميلات والملصقات وصورة القائمة،
 *         وصور «العرض مرة واحدة» التلقائية الأقدم من 3 ساعات) ويحافظ على
 *         الجلسة والإعدادات والمخازن الدائمة، ويرد بعدد الملفات والمساحة
 *         المحررة برسالة عربية قصيرة.
 */
import { ROOT } from '../config.js';
import { frame } from '../lib/frames.js';
import { cleanupBotTemp, formatCleanupBytes, MANUAL_CACHE_AGE_MS } from '../lib/cleanup.js';

export const cleanupCommand = {
  id: 'cleanup',
  name: 'تنظيف',
  aliases: ['نظف', 'مسح', 'clean', 'cleanup'],
  category: 'owner',
  description: 'حذف الملفات المؤقتة وتحرير المساحة (للمالك فقط)',
  usage: '.تنظيف',
  ownerOnly: true,
  async run(ctx) {
    const root = ctx.root || ROOT;
    const now = typeof ctx.now === 'function' ? ctx.now() : Date.now();
    const res = cleanupBotTemp({
      root,
      now,
      maxAgeMs: 0,
      cacheAgeMs: MANUAL_CACHE_AGE_MS,
      images: ctx.images,
      logger: ctx.logger
    });
    if (!res.files) {
      return ctx.reply(
        frame('🧹 تنظيف', [
          'ما فيه ملفات مؤقتة تحتاج حذف',
          'الجلسة والإعدادات والمحفوظات سليمة ✅'
        ])
      );
    }
    return ctx.reply(
      frame('🧹 تنظيف', [
        `حُذف ${res.files} ملفًا مؤقتًا`,
        `المساحة المحررة: ${formatCleanupBytes(res.bytes)}`,
        'الجلسة والإعدادات والمحفوظات الدائمة ما انلمست ✅'
      ])
    );
  }
};

export const cleanupCommands = [cleanupCommand];
