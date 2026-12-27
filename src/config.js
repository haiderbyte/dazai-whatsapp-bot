/**
 * ملف: src/config.js
 * الوظيفة: تحميل الإعدادات من config/config.json مع دمج النموذج، قراءة
 *         متغيرات البيئة (.env)، التحقق من القيم وإصلاح الخطرة، الحفظ
 *         الذرّي مع نسخة احتياطية، وإخفاء الأسرار قبل العرض/الكتابة.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultProvidersConfig, CATALOGS } from './lib/providers.js';
import { canonicalPhone } from './lib/permissions.js';
import { DEFAULT_MENU_IMAGE } from './lib/menu-image.js';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** رقم المالك الافتراضي (بصيغة دولية بأرقام لاتينية) — يُستخدم إذا كانت قائمة المالكين فارغة */
export const DEFAULT_OWNERS = Object.freeze(['967778668253']);


export function loadEnv(root = ROOT) {
  try {
    // Node 20.12+ / 22 / 24: يقرأ .env دون أي حزمة خارجية
    if (typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(path.join(root, '.env'));
    }
  } catch {
    // لا يوجد .env — عادي
  }
}

export function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function deepMerge(base, extra) {
  const out = { ...base };
  if (!isPlainObject(extra)) return out;
  for (const [k, v] of Object.entries(extra)) {
    if (isPlainObject(v) && isPlainObject(out[k])) {
      out[k] = deepMerge(out[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

export function isHttpUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'https:';
  } catch {
    return false;
  }
}

function toInt(v, fallback, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

/** يتحقق من قسم مزوّدات الذكاء الاحتياطية ويطبّع قيمه */
export function validateProviders(providers) {
  const def = defaultProvidersConfig();
  const p = isPlainObject(providers) ? providers : {};
  p.enabled = p.enabled !== false;
  p.timeoutMs = toInt(p.timeoutMs, def.timeoutMs, 3000, 120000);
  p.maxAttempts = toInt(p.maxAttempts, def.maxAttempts, 1, 10);
  for (const key of ['chat', 'translate', 'image', 'tts', 'download', 'search']) {
    const list = Array.isArray(p[key]) ? p[key] : def[key];
    const catalog = CATALOGS[key] || {};
    p[key] = list
      .filter((id) => typeof id === 'string')
      .map((id) => id.trim())
      .filter((id) => id && Boolean(catalog[id]))
      .slice(0, 20);
  }
  // مفتاح Stellar Labs لمزوّدات التحميل (يُفضّل ضبطه في .env باسم STELLAR_KEY)
  const stellar = isPlainObject(p.stellar) ? p.stellar : {};
  p.stellar = { key: String(stellar.key || '').trim().slice(0, 300) };
  delete p.keys;
  return p;
}

/**
 * يتحقق من الإعدادات ويصلح القيم الخطرة بدل ما يتركها تمر.
 * يرمي خطأ فقط لو شيء جوهري ناقص.
 */
export function validateConfig(cfg) {
  if (!Array.isArray(cfg.prefixes) || cfg.prefixes.length === 0) {
    cfg.prefixes = ['.', '!', '/'];
  }
  cfg.prefixes = cfg.prefixes
    .filter((p) => typeof p === 'string' && p.length >= 1 && p.length <= 3)
    .slice(0, 6);
  if (cfg.prefixes.length === 0) cfg.prefixes = ['.'];

  // اسم البوت: الافتراضي «دزاري»، ونُرقّي الاسم القديم «دزاي» تلقائيًا
  cfg.botName = String(cfg.botName || 'دزاري').trim().slice(0, 40) || 'دزاري';
  if (cfg.botName === 'دزاي') cfg.botName = 'دزاري';

  // صورة رأس القائمة الرئيسية (مسار نسبي لجذر المشروع، أو فارغ لإيقاف الصورة)
  cfg.menuImage =
    cfg.menuImage === undefined || cfg.menuImage === null
      ? DEFAULT_MENU_IMAGE
      : String(cfg.menuImage).trim().slice(0, 300);

  // المالكون: نقبل أي صيغة عند القراءة (+967…، 967…، 00967…، أرقام عربية)
  // ونخزّنها دائمًا أرقامًا لاتينية بصيغة دولية (967...)؛ وإن كانت فارغة فالمالك الافتراضي محمد
  if (!Array.isArray(cfg.owners)) cfg.owners = [];
  cfg.owners = [...new Set(cfg.owners.map((o) => canonicalPhone(o)).filter((o) => o.length >= 6 && o.length <= 16))];
  if (cfg.owners.length === 0) cfg.owners = [...DEFAULT_OWNERS];

  // شخصية البوت (تحددها «.شخصيه» من المالك وتُضاف لتعليمات الذكاء)
  cfg.personality = String(cfg.personality || '').slice(0, 300);

  // Dazai API الخاص بالمالك (1.10.7): الرابط والمفتاح (DAZAI_API_KEY في .env)
  cfg.dazaiApiUrl = String(cfg.dazaiApiUrl || 'https://dazai-api.vercel.app').trim().replace(/\/+$/, '');
  if (!isHttpUrl(cfg.dazaiApiUrl)) cfg.dazaiApiUrl = 'https://dazai-api.vercel.app';
  cfg.dazaiApiKey = String(cfg.dazaiApiKey || '').trim().slice(0, 300);

  cfg.ai = cfg.ai || {};
  if (!isHttpUrl(cfg.ai.baseUrl)) {
    throw new Error('ai.baseUrl لازم يبدأ بـ https:// ويكون رابطًا صالحًا');
  }
  cfg.ai.baseUrl = cfg.ai.baseUrl.replace(/\/+$/, '');
  cfg.ai.temperature = Math.min(1.5, Math.max(0, Number(cfg.ai.temperature) || 0.4));
  cfg.ai.maxTokens = toInt(cfg.ai.maxTokens, 600, 60, 4000);
  cfg.ai.timeoutMs = toInt(cfg.ai.timeoutMs, 45000, 3000, 120000);
  cfg.ai.historyTurns = toInt(cfg.ai.historyTurns, 6, 0, 20);

  // مزوّدات الذكاء والأدوات الاحتياطية
  cfg.providers = validateProviders(cfg.providers);

  // الحالات + القراءة التلقائية
  cfg.statusReact = Boolean(cfg.statusReact);
  cfg.statusEmoji = String(cfg.statusEmoji || '🔥').slice(0, 8);
  cfg.readReceipts = Boolean(cfg.readReceipts);
  // حفظ وسائط «العرض مرة واحدة» تلقائيًا في مخزن الصور (إعداد المالك، افتراضيًا متوقف)
  cfg.viewOnceAutoSave = Boolean(cfg.viewOnceAutoSave);

  cfg.economy = cfg.economy || {};
  // قيم افتراضية لكل مفتاح اقتصاد حتى لا يصبح الصفر افتراضيًا عند غياب المفتاح
  const ecoIntDefaults = {
    workCooldownMs: 1800000,
    crimeCooldownMs: 1200000,
    stealCooldownMs: 1800000,
    giftCooldownMs: 28800000,
    transferCooldownMs: 60000,
    shieldCost: 500,
    shieldDurationMs: 86400000,
    minTransfer: 10,
    xpPerLevel: 500,
    dailyCooldownMs: 86400000,
    mineCooldownMs: 1800000,
    gemValue: 100
  };
  for (const [k, fallback] of Object.entries(ecoIntDefaults)) {
    cfg.economy[k] = toInt(cfg.economy[k], fallback, 0, 30 * 24 * 3600 * 1000);
  }
  cfg.economy.shieldCost = Math.max(0, cfg.economy.shieldCost);
  cfg.economy.minTransfer = Math.max(1, cfg.economy.minTransfer);
  cfg.economy.xpPerLevel = Math.max(50, cfg.economy.xpPerLevel);
  cfg.economy.gemValue = Math.max(1, cfg.economy.gemValue);
  const sellRate = Number(cfg.economy.sellRate);
  cfg.economy.sellRate = Number.isFinite(sellRate) ? Math.min(1, Math.max(0, sellRate)) : 0.5;

  cfg.groups = cfg.groups || {};
  cfg.groups.defaults = cfg.groups.defaults || {};
  const d = cfg.groups.defaults;
  d.welcome = Boolean(d.welcome);
  d.antilink = Boolean(d.antilink);
  d.revealDeleted = Boolean(d.revealDeleted);
  d.goodbye = Boolean(d.goodbye);
  if (!['delete', 'warn', 'kick'].includes(d.antilinkAction)) d.antilinkAction = 'delete';
  d.warnsToKick = toInt(d.warnsToKick, 3, 1, 10);
  d.welcomeText = String(d.welcomeText || 'أهلًا {name} في المجموعة 👋').slice(0, 300);
  d.goodbyeText = String(d.goodbyeText || 'مع السلامة {name} 👋').slice(0, 300);

  cfg.limits = cfg.limits || {};
  cfg.limits.commandPerMinute = toInt(cfg.limits.commandPerMinute, 20, 1, 120);
  cfg.limits.aiPerFiveMinutes = toInt(cfg.limits.aiPerFiveMinutes, 8, 1, 60);
  cfg.limits.minSendIntervalMs = toInt(cfg.limits.minSendIntervalMs, 700, 0, 5000);
  cfg.limits.maxMessageLength = toInt(cfg.limits.maxMessageLength, 3500, 200, 6000);
  cfg.limits.maxMediaBytes = toInt(cfg.limits.maxMediaBytes, 15 * 1024 * 1024, 1024, 64 * 1024 * 1024);
  cfg.limits.maxConcurrentTasks = toInt(cfg.limits.maxConcurrentTasks, 16, 1, 100);

  cfg.dashboard = cfg.dashboard || {};
  cfg.dashboard.enabled = cfg.dashboard.enabled !== false;
  cfg.dashboard.host = String(cfg.dashboard.host || '127.0.0.1');
  cfg.dashboard.port = toInt(cfg.dashboard.port, 3200, 1024, 65535);

  cfg.session = cfg.session || {};
  cfg.session.dbPath = String(cfg.session.dbPath || 'session/baileys.db');

  // 1.10.24: تنظيف تلقائي للملفات المؤقتة (عند التشغيل ثم كل فترة)
  cfg.cleanup = isPlainObject(cfg.cleanup) ? cfg.cleanup : {};
  cfg.cleanup.enabled = cfg.cleanup.enabled !== false;
  cfg.cleanup.intervalHours = toInt(cfg.cleanup.intervalHours, 6, 1, 168);
  cfg.cleanup.maxAgeHours = toInt(cfg.cleanup.maxAgeHours, 24, 1, 720);

  return cfg;
}

export function loadConfig({ root = ROOT } = {}) {
  loadEnv(root);

  const examplePath = path.join(root, 'config', 'config.example.json');
  const configPath = process.env.CONFIG_PATH
    ? path.resolve(root, process.env.CONFIG_PATH)
    : path.join(root, 'config', 'config.json');

  if (!fs.existsSync(configPath)) {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.copyFileSync(examplePath, configPath);
    try {
      fs.chmodSync(configPath, 0o600);
    } catch {
      // ويندوز لا يدعم chmod
    }
  }

  let userCfg = {};
  try {
    userCfg = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (e) {
    throw new Error(`تعذّر قراءة ملف الإعدادات ${configPath}: ${e.message}`);
  }
  const defaults = JSON.parse(fs.readFileSync(examplePath, 'utf8'));
  const cfg = deepMerge(defaults, userCfg);

  // متغيرات البيئة تتغلب على الملف (الأسرار تبقى في .env)
  if (process.env.DZAI_AI_URL) cfg.ai.baseUrl = process.env.DZAI_AI_URL;
  if (process.env.DZAI_AI_KEY) cfg.ai.apiKey = process.env.DZAI_AI_KEY;
  if (process.env.DZAI_MODEL) cfg.ai.model = process.env.DZAI_MODEL;
  if (process.env.DAZAI_API_KEY) cfg.dazaiApiKey = process.env.DAZAI_API_KEY;
  if (process.env.DAZAI_API_URL) cfg.dazaiApiUrl = process.env.DAZAI_API_URL;
  if (process.env.DASHBOARD_TOKEN) cfg.dashboard.token = process.env.DASHBOARD_TOKEN;
  if (process.env.DASHBOARD_PORT) cfg.dashboard.port = Number(process.env.DASHBOARD_PORT);
  if (process.env.DASHBOARD_HOST) cfg.dashboard.host = process.env.DASHBOARD_HOST;
  if (process.env.SESSION_DB) cfg.session.dbPath = process.env.SESSION_DB;
  if (process.env.BOT_PHONE) cfg.phone = process.env.BOT_PHONE;
  if (process.env.BOT_OWNERS) cfg.owners = process.env.BOT_OWNERS.split(',').map((s) => s.trim());
  if (process.env.MENU_IMAGE !== undefined) cfg.menuImage = process.env.MENU_IMAGE;
  if (process.env.VIEW_ONCE_SAVE !== undefined) {
    cfg.viewOnceAutoSave = !['0', 'false', 'off', 'لا'].includes(String(process.env.VIEW_ONCE_SAVE).trim().toLowerCase());
  }

  cfg.providers = isPlainObject(cfg.providers) ? cfg.providers : {};
  if (process.env.PROVIDERS_ENABLED === '0' || process.env.PROVIDERS_ENABLED === 'false') {
    cfg.providers.enabled = false;
  }

  validateConfig(cfg);

  // إرفاق نسخة البوت واسم المطوّر من package.json للعرض في «.معلومات» و«.المطور»
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    cfg.version = String(pkg.version || '1.0.0');
    cfg.author = pkg.author && typeof pkg.author === 'string' ? pkg.author : 'محمد (haiderbyte)';
  } catch {
    cfg.version = '1.0.0';
    cfg.author = 'محمد (haiderbyte)';
  }

  return { config: cfg, configPath, root };
}

/** كتابة ذرّية مع نسخة احتياطية قبل التعديل */
export function saveConfig(configPath, cfg) {
  const dir = path.dirname(configPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${configPath}.${process.pid}.tmp`;
  if (fs.existsSync(configPath)) {
    try {
      fs.copyFileSync(configPath, `${configPath}.bak`);
    } catch {
      // تجاهل فشل النسخ الاحتياطي
    }
  }
  fs.writeFileSync(tmp, `${JSON.stringify(cfg, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, configPath);
  try {
    fs.chmodSync(configPath, 0o600);
  } catch {
    // ويندوز
  }
}

/** نسخة آمنة للعرض في اللوحة: بلا مفاتيح ولا رموز */
export function redactConfig(cfg) {
  const copy = JSON.parse(JSON.stringify(cfg));
  if (copy.ai) copy.ai.apiKey = copy.ai.apiKey ? '••••' : '';
  if (copy.dazaiApiKey) copy.dazaiApiKey = copy.dazaiApiKey ? '••••' : '';
  if (copy.dashboard) copy.dashboard.token = copy.dashboard.token ? '••••' : '';
  if (copy.providers?.stellar) copy.providers.stellar.key = copy.providers.stellar.key ? '••••' : '';
  return copy;
}

/** نسخة تُكتب على القرص: لا نكتب أسرارًا جاءت من متغيرات البيئة */
export function configForDisk(cfg) {
  const copy = JSON.parse(JSON.stringify(cfg));
  if (process.env.DZAI_AI_KEY) copy.ai.apiKey = '';
  if (process.env.DAZAI_API_KEY) copy.dazaiApiKey = '';
  if (process.env.DASHBOARD_TOKEN) copy.dashboard.token = '';
  if (process.env.BOT_PHONE) copy.phone = '';
  if (process.env.STELLAR_KEY && copy.providers?.stellar) copy.providers.stellar.key = '';
  return copy;
}
