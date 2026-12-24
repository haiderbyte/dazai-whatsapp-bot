import path from 'node:path';
import { loadConfig } from './config.js';
import { logger } from './logger.js';
import { buildRegistry } from './commands/index.js';
import { EconomyStore } from './data/economy.js';
import { GroupSettingsStore } from './data/groups.js';
import { AIClient } from './lib/ai.js';
import { SlidingWindowLimiter, Cooldowns } from './lib/ratelimit.js';
import { createBot } from './bot.js';
import { startDashboard } from './dashboard.js';

async function main() {
  const { config: cfg, configPath, root } = loadConfig();
  const dataDir = path.join(root, 'data');

  const registry = buildRegistry();
  const economy = new EconomyStore({ dataDir, config: cfg.economy });
  const groups = new GroupSettingsStore({ dataDir, config: cfg });
  const ai = new AIClient({ ...cfg.ai, image: cfg.image });

  const runtime = {
    startedAt: Date.now(),
    connected: false,
    connectedAt: null,
    fatal: null,
    sock: null,
    handler: null,
    groupCache: null,
    reconnectCount: 0,
    stats: { messagesHandled: 0 },
    aiHistory: new Map()
  };

  const services = {
    cfg,
    root,
    economy,
    groups,
    ai,
    runtime,
    registry,
    cooldowns: new Cooldowns(),
    limiters: {
      commands: new SlidingWindowLimiter({ limit: cfg.limits.commandPerMinute, windowMs: 60_000 }),
      ai: new SlidingWindowLimiter({ limit: cfg.limits.aiPerFiveMinutes, windowMs: 5 * 60_000 })
    }
  };

  const bot = createBot({ cfg, root, logger, services });
  const dashboard = startDashboard({ cfg, configPath, services, logger });

  logger.info(
    { bot: cfg.botName, prefixes: cfg.prefixes, ai: cfg.ai.enabled, aiUrl: cfg.ai.baseUrl },
    'بدء تشغيل بوت واتساب دزاي'
  );

  await bot.connect();

  let shuttingDown = false;
  const shutdown = async (sig) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ sig }, 'إيقاف البوت...');
    try {
      await bot.stop();
      economy.close();
      groups.close();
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
