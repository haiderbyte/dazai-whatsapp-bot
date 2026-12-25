/**
 * ملف: src/lib/menu-image.js
 * الوظيفة: تجهيز صورة رأس القائمة الرئيسية (assets/menu.jpg افتراضيًا) التي
 *         تُرسل مع نص القائمة المختصر كتعليق عليها، مع قراءة آمنة من مسار
 *         الإعدادات menuImage، وفحص النوع بالامتداد وبصمة الملف، وذاكرة مؤقتة.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** الجذر الافتراضي للمشروع (نسبي إلى src/lib) */
export const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** المسار الافتراضي لصورة رأس القائمة */
export const DEFAULT_MENU_IMAGE = 'assets/menu.jpg';

/** أقصى حجم مقبول لصورة القائمة (4 ميجابايت) */
export const MENU_IMAGE_MAX_BYTES = 4 * 1024 * 1024;

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp'
};

const DISABLED_VALUES = ['none', 'off', '0', 'false', 'لا', 'بدون'];

/** ذاكرة مؤقتة: المسار → { mtimeMs, size, buffer, mimetype } */
const cache = new Map();

/** يحدد نوع الصورة من بصمة أول بايتات الملف */
export function detectImageMime(buffer) {
  const b = buffer;
  if (!b || b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/**
 * يحوّل إعداد menuImage إلى مسار مطلق، أو null إذا كانت الصورة متوقفة.
 * المسار النسبي يُحسب من جذر المشروع، والمطلق يُستخدم كما هو.
 */
export function resolveMenuImagePath(cfg = {}, root = DEFAULT_ROOT) {
  const raw = cfg.menuImage === undefined ? DEFAULT_MENU_IMAGE : String(cfg.menuImage ?? '').trim();
  if (!raw || DISABLED_VALUES.includes(raw.toLowerCase())) return null;
  return path.isAbsolute(raw) ? raw : path.resolve(root, raw);
}

/**
 * يحمّل صورة القائمة جاهزة للإرسال: { buffer, mimetype, path } أو null
 * إذا كان المسار معطلًا أو الملف غير موجود/غير صورة/أكبر من الحد.
 */
export function loadMenuImage(cfg = {}, root = DEFAULT_ROOT, { maxBytes = MENU_IMAGE_MAX_BYTES } = {}) {
  try {
    const file = resolveMenuImagePath(cfg, root);
    if (!file) return null;
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size === 0 || stat.size > maxBytes) return null;
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit;
    const buffer = fs.readFileSync(file);
    const mimetype = detectImageMime(buffer) || MIME_BY_EXT[path.extname(file).toLowerCase()] || null;
    if (!mimetype) return null;
    const entry = { buffer, mimetype, path: file };
    cache.set(file, { ...entry, mtimeMs: stat.mtimeMs, size: stat.size });
    return entry;
  } catch {
    return null;
  }
}

/** تفريغ الذاكرة المؤقتة (للاختبارات) */
export function clearMenuImageCache() {
  cache.clear();
}
