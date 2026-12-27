/**
 * ملف: src/lib/cleanup.js
 * الوظيفة: تنظيف الملفات المؤقتة للبوت (1.10.24) — يحذف مؤقتات
 *         session/tmp وtmp/ والذاكرة المؤقتة (تحميلات وملصقات وصورة
 *         القائمة وصور «العرض مرة واحدة» التلقائية) الأقدم من مدة معينة،
 *         مع الحفاظ على بيانات الجلسة (baileys.db ومجلد المصادقة)
 *         والإعدادات والمخازن الدائمة. يُستخدم في أمر «.تنظيف»
 *         وللتنظيف التلقائي عند التشغيل وكل فترة.
 */
import fs from 'node:fs';
import path from 'node:path';

/** المدة الافتراضية للتنظيف التلقائي: 24 ساعة */
export const AUTO_CLEAN_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** المدة الافتراضية لتنظيف الذاكرة المؤقتة يدويًا: 3 ساعات */
export const MANUAL_CACHE_AGE_MS = 3 * 60 * 60 * 1000;
/** الفاصل الافتراضي للتنظيف التلقائي: 6 ساعات */
export const AUTO_CLEAN_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** مجلدات مؤقتة تُحذف محتوياتها (كلها يدويًا، والأقدم من المدة في التلقائي) */
export const TEMP_DIRS = Object.freeze(['tmp', 'session/tmp']);

/** مجلدات ذاكرة مؤقتة (تحميلات/ملصقات/صور) تُحذف منها الملفات الأقدم من المدة فقط */
export const CACHE_DIRS = Object.freeze([
  'session/menu-image',
  'session/cache',
  'session/downloads',
  'session/media',
  'session/stickers',
  'session/viewonce'
]);

/** أسماء محمية لا تُحذف أبدًا */
const PROTECTED_BASENAMES = Object.freeze([
  'baileys.db',
  'baileys.db-wal',
  'baileys.db-shm',
  'baileys.db-journal',
  'creds.json'
]);

/** ملفات مؤقتة متناثرة في جذر session (وليست داخل مجلداتها المعروفة) */
const STRAY_SESSION_TEMP = /(\.tmp$|\.tmp-|\.part$|\.crdownload$|^tmp[-_.])/i;

/** يحوّل مسارًا إلى مسار نسبي بفواصل / بالنسبة لجذر المشروع */
export function relativePath(root, target) {
  return path.relative(path.resolve(root), path.resolve(target)).split(path.sep).join('/');
}

/** هل الملف/المجلد ضمن مجلدات التنظيف المسموحة فقط؟ */
export function isCleanupTarget(root, target) {
  const rel = relativePath(root, target);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return false;
  return [...TEMP_DIRS, ...CACHE_DIRS].some((dir) => rel === dir || rel.startsWith(`${dir}/`));
}

/** هل الاسم/المسار محمي (جلسة/إعدادات) رغم وقوعه ضمن نطاق التنظيف؟ */
export function isProtectedPath(root, target) {
  const rel = relativePath(root, target);
  const base = path.basename(rel);
  if (PROTECTED_BASENAMES.includes(base)) return true;
  if (rel === 'session' || rel === 'session/baileys') return true;
  return false;
}

/** يحوّل عدد بايتات إلى نص عربي قصير مقروء */
export function formatCleanupBytes(bytes, decimals = 1) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const value = n / 1024 ** i;
  const fixed = i === 0 ? Math.round(value) : Number(value.toFixed(decimals));
  return `${fixed} ${units[i]}`;
}

function safeLstat(p) {
  try {
    return fs.lstatSync(p);
  } catch {
    return null;
  }
}

function removeFile(root, file, st, result, logger) {
  if (!isCleanupTarget(root, file) || isProtectedPath(root, file)) return;
  try {
    fs.unlinkSync(file);
    result.files += 1;
    result.bytes += Number(st?.size) || 0;
  } catch (err) {
    result.errors += 1;
    logger?.warn?.({ err: err?.message, file }, 'تعذّر حذف ملف مؤقت');
  }
}

/** يمشي داخل مجلد ويحذف ما مضى على آخر تعديله المدة المحددة على الأقل */
function cleanDirectory(root, dir, { now, minAgeMs, result, logger }) {
  const stat = safeLstat(dir);
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) return;
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const st = safeLstat(full);
    if (!st) continue;
    if (st.isDirectory() && !st.isSymbolicLink()) {
      cleanDirectory(root, full, { now, minAgeMs, result, logger });
      try {
        if (fs.readdirSync(full).length === 0) fs.rmdirSync(full);
      } catch {
        // المجلد غير فارغ أو تعذّر حذفه — نتجاهل
      }
      continue;
    }
    if (st.isSymbolicLink() || !st.isFile()) continue;
    const age = now - (Number(st.mtimeMs) || 0);
    if (age < minAgeMs) continue;
    removeFile(root, full, st, result, logger);
  }
}

/** ملفات مؤقتة يتيمة مباشرة داخل session/ (وليست بيانات الجلسة) */
function cleanStraySessionFiles(root, sessionDir, { now, minAgeMs, result, logger }) {
  const stat = safeLstat(sessionDir);
  if (!stat || !stat.isDirectory() || stat.isSymbolicLink()) return;
  let entries = [];
  try {
    entries = fs.readdirSync(sessionDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!STRAY_SESSION_TEMP.test(entry.name)) continue;
    const full = path.join(sessionDir, entry.name);
    if (isProtectedPath(root, full)) continue;
    const st = safeLstat(full);
    if (!st || !st.isFile()) continue;
    const age = now - (Number(st.mtimeMs) || 0);
    if (age < minAgeMs) continue;
    try {
      fs.unlinkSync(full);
      result.files += 1;
      result.bytes += Number(st.size) || 0;
    } catch (err) {
      result.errors += 1;
      logger?.warn?.({ err: err?.message, file: full }, 'تعذّر حذف ملف مؤقت');
    }
  }
}

/**
 * ينظّف الملفات المؤقتة للبوت.
 * @param {{
 *   root: string,
 *   now?: number,
 *   maxAgeMs?: number,   // لمجلدات tmp: 0 يعني حذف كل شيء (وضع الأمر اليدوي)
 *   cacheAgeMs?: number, // لذاكرة التحميلات/الملصقات/الصور المؤقتة
 *   images?: object,      // ImageStore لحذف صور «العرض مرة واحدة» التلقائية القديمة
 *   logger?: object
 * }} opts
 * @returns {{ files: number, bytes: number, errors: number, areas: Record<string, { files: number, bytes: number }> }}
 */
export function cleanupBotTemp({
  root,
  now = Date.now(),
  maxAgeMs = 0,
  cacheAgeMs = MANUAL_CACHE_AGE_MS,
  images = null,
  logger = null
} = {}) {
  const result = { files: 0, bytes: 0, errors: 0, areas: {} };
  if (!root) return result;
  const rootDir = path.resolve(root);
  const tempAge = Math.max(0, Number(maxAgeMs) || 0);
  const cacheAge = Math.max(0, Number(cacheAgeMs) || 0);

  for (const rel of TEMP_DIRS) {
    const dir = path.resolve(rootDir, rel);
    const before = result.files;
    const bytesBefore = result.bytes;
    cleanDirectory(rootDir, dir, { now, minAgeMs: tempAge, result, logger });
    result.areas[rel] = { files: result.files - before, bytes: result.bytes - bytesBefore };
  }

  for (const rel of CACHE_DIRS) {
    const dir = path.resolve(rootDir, rel);
    const before = result.files;
    const bytesBefore = result.bytes;
    cleanDirectory(rootDir, dir, { now, minAgeMs: cacheAge, result, logger });
    result.areas[rel] = { files: result.files - before, bytes: result.bytes - bytesBefore };
  }

  const beforeStray = result.files;
  const bytesBeforeStray = result.bytes;
  cleanStraySessionFiles(rootDir, path.resolve(rootDir, 'session'), {
    now,
    minAgeMs: cacheAge,
    result,
    logger
  });
  result.areas.sessionStray = {
    files: result.files - beforeStray,
    bytes: result.bytes - bytesBeforeStray
  };

  // صور «العرض مرة واحدة» المحفوظة تلقائيًا (auto) الأقدم من المدة
  if (images && typeof images.removeAutoOlderThan === 'function') {
    try {
      const imgs = images.removeAutoOlderThan(cacheAge, now);
      result.files += Number(imgs?.files) || 0;
      result.bytes += Number(imgs?.bytes) || 0;
      result.areas.viewOnceAuto = {
        files: Number(imgs?.files) || 0,
        bytes: Number(imgs?.bytes) || 0
      };
    } catch (err) {
      result.errors += 1;
      logger?.warn?.({ err: err?.message }, 'تعذّر تنظيف صور العرض مرة واحدة التلقائية');
    }
  }

  return result;
}

/**
 * يبدأ التنظيف التلقائي: مرة بعد التشغيل بلحظات ثم كل فترة (افتراضيًا 6 ساعات)
 * للملفات المؤقتة الأقدم من 24 ساعة. يُعيد دالة إيقاف.
 */
export function startAutoCleanup({
  root,
  images = null,
  cfg = {},
  logger = null,
  timers = { setTimeout, clearTimeout, setInterval, clearInterval }
} = {}) {
  const conf = cfg && typeof cfg === 'object' ? cfg : {};
  if (conf.enabled === false) return () => {};
  const intervalMs = Math.max(
    60 * 60 * 1000,
    Number(conf.intervalHours || 6) * 60 * 60 * 1000
  );
  const maxAgeMs = Math.max(60 * 60 * 1000, Number(conf.maxAgeHours || 24) * 60 * 60 * 1000);

  const run = () => {
    try {
      const res = cleanupBotTemp({
        root,
        images,
        maxAgeMs,
        cacheAgeMs: maxAgeMs,
        logger
      });
      if (res.files > 0) {
        logger?.info?.(
          { files: res.files, bytes: res.bytes },
          'تنظيف تلقائي للملفات المؤقتة'
        );
      }
      return res;
    } catch (err) {
      logger?.warn?.({ err: err?.message }, 'فشل التنظيف التلقائي');
      return null;
    }
  };

  let intervalTimer = null;
  const startTimer = timers.setTimeout(() => {
    run();
    intervalTimer = timers.setInterval(run, intervalMs);
    intervalTimer?.unref?.();
  }, 15000);
  startTimer?.unref?.();

  return () => {
    try {
      timers.clearTimeout(startTimer);
      if (intervalTimer) timers.clearInterval(intervalTimer);
    } catch {
      // تجاهل
    }
  };
}
