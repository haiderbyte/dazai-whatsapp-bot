/**
 * ملف: src/lib/menu-image.js
 * الوظيفة: تجهيز صورة رأس القائمة الرئيسية (assets/menu.jpg افتراضيًا) التي
 *         تُرسل مع نص القائمة المختصر كتعليق عليها. تدعم 1.8.0 أيضًا رابطًا
 *         خارجيًا (menuImageUrl أو MENU_IMAGE_URL) يُنزَّل إلى ذاكرة محلية
 *         ويُستخدم بدل الملف المحلي، مع رجوع للملف المحلي إذا فشل الرابط.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

/** الجذر الافتراضي للمشروع (نسبي إلى src/lib) */
export const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** المسار الافتراضي لصورة رأس القائمة */
export const DEFAULT_MENU_IMAGE = 'assets/menu.jpg';

/** رابط احتياطي لصورة القائمة من المستودع (لو الملف المحلي غير موجود على النسخة المنشورة) */
export const FALLBACK_MENU_IMAGE_URL =
  'https://cdn.jsdelivr.net/gh/haiderbyte/dazai-whatsapp-bot@main/assets/menu.jpg';

/** أقصى حجم مقبول لصورة القائمة (4 ميجابايت) */
export const MENU_IMAGE_MAX_BYTES = 4 * 1024 * 1024;

/** مدة صلاحية الصورة المنزَّلة من رابط خارجي (12 ساعة) */
export const MENU_IMAGE_URL_TTL_MS = 12 * 60 * 60 * 1000;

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
 * يتحقق من رابط صورة القائمة الخارجي: MENU_IMAGE_URL (البيئة) أولًا ثم
 * menuImageUrl من الإعدادات. يقبل https فقط ويرجع null إذا كان فارغًا/معطّلًا.
 */
export function resolveMenuImageUrl(cfg = {}, env = process.env) {
  const raw = String(env?.MENU_IMAGE_URL ?? cfg.menuImageUrl ?? '').trim();
  if (!raw || DISABLED_VALUES.includes(raw.toLowerCase())) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/** مجلد ذاكرة الصورة المنزَّلة */
export function menuImageCacheDir(root = DEFAULT_ROOT) {
  return path.resolve(root, 'session', 'menu-image');
}

/** مسار ملف الصورة المنزَّلة لرابط معيّن (اسم من بصمة الرابط) */
export function menuImageCachePath(root = DEFAULT_ROOT, url = '') {
  const hash = crypto.createHash('sha1').update(String(url)).digest('hex').slice(0, 16);
  return path.join(menuImageCacheDir(root), `${hash}.img`);
}

/** يقرأ ملف صورة ويتحقق منه (مع ذاكرة مؤقتة حسب mtime والحجم) */
function readImageFile(file, maxBytes) {
  if (!file) return null;
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return null;
  }
  if (!stat.isFile() || stat.size === 0 || stat.size > maxBytes) return null;
  const hit = cache.get(file);
  if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit;
  const buffer = fs.readFileSync(file);
  const mimetype = detectImageMime(buffer) || MIME_BY_EXT[path.extname(file).toLowerCase()] || null;
  if (!mimetype) return null;
  const entry = { buffer, mimetype, path: file };
  cache.set(file, { ...entry, mtimeMs: stat.mtimeMs, size: stat.size });
  return entry;
}

/**
 * ينزّل صورة القائمة من الرابط الخارجي إن وُجد ويحفظها في ذاكرة محلية.
 * يرجع مسار الملف المحفوظ، أو null إذا ما فيه رابط أو فشل التنزيل/الفحص.
 * لا يرمي أبدًا (الفشل يعني الرجوع للملف المحلي).
 */
export async function prefetchMenuImage(
  cfg = {},
  root = DEFAULT_ROOT,
  {
    fetchImpl = fetch,
    timeoutMs = 10000,
    maxBytes = MENU_IMAGE_MAX_BYTES,
    ttlMs = MENU_IMAGE_URL_TTL_MS,
    env = process.env,
    force = false
  } = {}
) {
  try {
    const url = resolveMenuImageUrl(cfg, env);
    if (!url) return null;
    const file = menuImageCachePath(root, url);
    if (!force && fs.existsSync(file)) {
      const st = fs.statSync(file);
      if (st.isFile() && st.size > 0 && st.size <= maxBytes && Date.now() - st.mtimeMs < ttlMs) return file;
    }
    const res = await fetchImpl(url, {
      headers: { 'user-agent': 'DazaiWhatsAppBot/1.8', accept: 'image/*' },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res?.ok) return null;
    const len = Number(res.headers?.get?.('content-length') || 0);
    if (len && len > maxBytes) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > maxBytes) return null;
    const mime =
      detectImageMime(buf) ||
      String(res.headers?.get?.('content-type') || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
    if (!/^image\/(?:jpeg|png|webp)$/i.test(mime)) return null;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, file);
    cache.delete(file);
    return file;
  } catch {
    return null;
  }
}

/**
 * يحمّل صورة القائمة جاهزة للإرسال: { buffer, mimetype, path, source } أو
 * null. لو فيه رابط خارجي منزَّل ناجح يُستخدم هو، وإلا يرجع للملف المحلي
 * (menuImage)، وإذا الاثنين فشلوا يرجع null.
 */
export function loadMenuImage(cfg = {}, root = DEFAULT_ROOT, { maxBytes = MENU_IMAGE_MAX_BYTES, env = process.env } = {}) {
  try {
    const url = resolveMenuImageUrl(cfg, env);
    if (url) {
      const remote = readImageFile(menuImageCachePath(root, url), maxBytes);
      if (remote) return { ...remote, source: 'url' };
    }
    const file = resolveMenuImagePath(cfg, root);
    if (!file) return null;
    const local = readImageFile(file, maxBytes);
    return local ? { ...local, source: 'file' } : null;
  } catch {
    return null;
  }
}

/** تفريغ الذاكرة المؤقتة (للاختبارات) */
export function clearMenuImageCache() {
  cache.clear();
}
