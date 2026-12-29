/**
 * ملف: src/index.js
 * الوظيفة: نقطة تشغيل البوت: تحميل الإعدادات، إنشاء المخازن (الاقتصاد،
 *         المجموعات، الوصول، الملصقات) والخدمات، تشغيل اتصال واتساب،
 *         تشغيل لوحة التحكم، ثم الإيقاف اللطيف عند إشارة النظام.
 */
import path from 'node:path';
import { loadConfig } from './config.js';
import { logger } from './logger.js';
import { buildRegistry } from './commands/index.js';
import { EconomyStore } from './data/economy.js';
import { GroupSettingsStore } from './data/groups.js';
import { AccessStore } from './data/access.js';
import { StickerStore } from './data/stickers.js';
import { ImageStore } from './data/images.js';
import { ExtraStore } from './data/extras.js';
import { saveConfig, configForDisk } from './config.js';
import { AIClient } from './lib/ai.js';
import { SlidingWindowLimiter, Cooldowns } from './lib/ratelimit.js';
import { createBot } from './bot.js';
import { startDashboard } from './dashboard.js';
import { prefetchMenuImage, resolveMenuImageUrl } from './lib/menu-image.js';
import { startAutoCleanup } from './lib/cleanup.js';

async function main() {
  const { config: cfg, configPath, root } = loadConfig();
  const dataDir = path.join(root, 'data');

  const registry = buildRegistry();
  const economy = new EconomyStore({ dataDir, config: cfg.economy });
  const groups = new GroupSettingsStore({ dataDir, config: cfg });
  const access = new AccessStore({ dataDir });
  const stickers = new StickerStore({ dataDir });
  const images = new ImageStore({ dataDir });
  // 1.12.0: مخزن المزايا الإضافية (وضع الغياب .غائب)
  const extra = new ExtraStore({ dataDir });
  // المزوّدات الاحتياطية تُمرَّر للعميل (ترجمة Google العامة وصوت Google TTS)
  const ai = new AIClient({ ...cfg.ai, image: cfg.image, providers: cfg.providers });

  const runtime = {
    startedAt: Date.now(),
    connected: false,
    connectedAt: null,
    fatal: null,
    sock: null,
    handler: null,
    groupCache: null,
    reconnectCount: 0,
    stats: { messagesHandled: 0, statusesSeen: 0 },
    aiHistory: new Map(),
    gameState: new Map(),
    reminders: new Map(),
    // إعادة تشغيل لطيفة: ينهي العملية ليعيد المشرف (pm2/systemd) تشغيلها
    restart: () => setTimeout(() => process.exit(0), 200).unref?.()
  };

  const services = {
    cfg,
    root,
    economy,
    groups,
    access,
    stickers,
    images,
    extra,
    ai,
    runtime,
    registry,
    // حفظ الإعدادات على القرص بعد تعديلها من أوامر المالك
    saveConfig: () => saveConfig(configPath, configForDisk(cfg)),
    cooldowns: new Cooldowns(),
    limiters: {
      commands: new SlidingWindowLimiter({ limit: cfg.limits.commandPerMinute, windowMs: 60_000 }),
      ai: new SlidingWindowLimiter({ limit: cfg.limits.aiPerFiveMinutes, windowMs: 5 * 60_000 })
    }
  };

  const bot = createBot({ cfg, root, logger, services });
  const dashboard = startDashboard({ cfg, configPath, services, logger });

  // 1.10.24: تنظيف تلقائي للملفات المؤقتة الأقدم من 24 ساعة عند التشغيل
  // وكل 6 ساعات (قابل للتعطيل من config.cleanup) حتى لا تثقل الجلسة والسيرفر.
  const stopCleanup = startAutoCleanup({ root, cfg: cfg.cleanup, logger });

  logger.info(
    { bot: cfg.botName, prefixes: cfg.prefixes, ai: cfg.ai.enabled, aiUrl: cfg.ai.baseUrl, providers: cfg.providers?.enabled },
    'بدء تشغيل بوت واتساب دزاري'
  );

  // صورة القائمة من رابط خارجي (MENU_IMAGE_URL / menuImageUrl): ننزّلها
  // للذاكرة المحلية أول ما يشتغل البوت ونجدّدها كل 6 ساعات؛ وإذا فشلت
  // نرجع تلقائيًا للملف المحلي assets/menu.jpg.
  if (resolveMenuImageUrl(cfg)) {
    prefetchMenuImage(cfg, root).catch(() => null);
    const menuImgTimer = setInterval(
      () => prefetchMenuImage(cfg, root, { force: true }).catch(() => null),
      6 * 60 * 60 * 1000
    );
    menuImgTimer.unref?.();
  }

  await bot.connect();

  let shuttingDown = false;
  const shutdown = async (sig) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ sig }, 'إيقاف البوت...');
    try {
      stopCleanup();
      await bot.stop();
      economy.close();
      groups.close();
      access.close();
      stickers.close();
      images.close();
      extra.close();
      await dashboard.close();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (err) => {
    logger.error({ err: err?.message }, 'وعد مرفوض غير معالَج');
  });
  process.on('uncaughtException', (err) => {
    logger.error({ err: err?.message }, 'استثناء غير متوقع');
  });
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('فشل بدء التشغيل:', err?.message || err);
  process.exit(1);
});
