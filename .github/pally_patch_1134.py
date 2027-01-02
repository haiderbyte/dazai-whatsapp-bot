# -*- coding: utf-8 -*-
# Patch 1.13.4: يطبّق تعديلات lib/ytdlp.js + handler.js + downloads.js + yuki-11026.js + whatsnew.js
import io, sys

def patch(path, pairs):
    s = io.open(path, encoding='utf-8').read()
    for old, new in pairs:
        if new in s:
            continue
        if old not in s:
            print('PATTERN NOT FOUND in', path, ':', old[:70].replace('\n', ' '))
            sys.exit(1)
        s = s.replace(old, new, 1)
    io.open(path, 'w', encoding='utf-8').write(s)
    print('patched', path)

# ---------- src/lib/ytdlp.js ----------
LIB_HELPERS = r'''/** 1.13.4: بيئة تشغيل yt-dlp مع مجلد استخراج مؤقت داخل مجلد البوت (يتجنب /tmp noexec أو الممتلئ) */
export function ytdlpTmpEnv({ baseDir = process.cwd(), env = process.env } = {}) {
  const { tmpDir } = ytdlpPaths({ baseDir });
  return { ...env, TMPDIR: tmpDir, TMP: tmpDir, TEMP: tmpDir };
}

/** ينزل ملفًا مباشرة إلى مسار (مع chmod +x) — تستخدمه بدائل yt-dlp (musl / zipapp) */
export async function downloadBinaryFile(url, destPath, { fetchImpl = globalThis.fetch, timeoutMs = YTDLP_DOWNLOAD_TIMEOUT_MS } = {}) {
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  let res;
  try {
    const signal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined;
    res = await fetchImpl(String(url), {
      redirect: 'follow',
      headers: { 'user-agent': 'dazai-whatsapp-bot/1.13.4' },
      signal
    });
  } catch (err) {
    throw ytError('install_failed', err?.message || 'network');
  }
  if (!res?.ok) throw ytError('install_failed', `http_${res?.status || 0}`);
  let buf;
  try {
    buf = Buffer.from(await res.arrayBuffer());
  } catch {
    throw ytError('install_failed', 'read');
  }
  if (!buf || buf.length < 100 * 1024) throw ytError('install_failed', 'small_file');
  const tmp = `${destPath}.download-${process.pid}`;
  await fs.writeFile(tmp, buf, { mode: 0o755 });
  await fs.rename(tmp, destPath);
  await fs.chmod(destPath, 0o755).catch(() => {});
  return buf.length;
}

/** هل python3 (أو python) متاح على السيرفر؟ يرجع اسم الأمر أو '' */
export async function findPython3({ env = process.env, execFileImpl } = {}) {
  for (const name of ['python3', 'python']) {
    try {
      const out = await runExecFile(execFileImpl, name, ['--version'], { timeout: 8000, windowsHide: true, env });
      const text = `${out?.stdout || ''} ${out?.stderr || ''}`;
      if (/python\s*3\./i.test(text)) return name;
    } catch {
      /* جرب الاسم الثاني */
    }
  }
  return '';
}

const runnableCache = new Map();
const capsCache = new Map();

/** يتحقق أن أداة yt-dlp تشتغل فعلًا على هذا السيرفر (--version) ويتذكر النتيجة */
async function checkRunnable(runner, { env, execFileImpl, timeoutMs = 25000 } = {}) {
  const statPath = runner.statPath || runner.binPath;
  const st = await fs.stat(statPath).catch(() => null);
  if (!st?.isFile() || st.size < 1024) return { ok: false, detail: 'missing_or_small' };
  const key = `${runner.binPath}|${statPath}|${st.size}|${st.mtimeMs}|${(runner.prefixArgs || []).join(' ')}`;
  const hit = runnableCache.get(key);
  if (hit) return hit;
  let result;
  try {
    const out = await runExecFile(execFileImpl, runner.binPath, [...(runner.prefixArgs || []), '--version'], {
      timeout: timeoutMs,
      killSignal: 'SIGKILL',
      windowsHide: true,
      env
    });
    const version = String(out?.stdout || '').split('\n')[0].trim();
    result = { ok: true, version: version || 'unknown' };
  } catch (err) {
    result = {
      ok: false,
      code: err?.code || 'failed',
      detail: String(err?.detail || err?.message || '').replace(/\s+/g, ' ').slice(0, 300)
    };
  }
  runnableCache.set(key, result);
  return result;
}

/** يفحص هل نسخة yt-dlp تدعم --js-runtimes و--remote-components (إصدارات 2025.11+) */
export async function probeYtDlpCaps(runner, { env, execFileImpl } = {}) {
  const key = `${runner.binPath}|${runner.version || ''}|${(runner.prefixArgs || []).join(' ')}`;
  if (capsCache.has(key)) return capsCache.get(key);
  let caps = { jsRuntime: false, remoteComponents: false };
  try {
    const out = await runExecFile(execFileImpl, runner.binPath, [...(runner.prefixArgs || []), '--help'], {
      timeout: 30000,
      killSignal: 'SIGKILL',
      windowsHide: true,
      env
    });
    const text = `${out?.stdout || ''}\n${out?.stderr || ''}`;
    caps = {
      jsRuntime: text.includes('--js-runtimes'),
      remoteComponents: text.includes('--remote-components')
    };
  } catch {
    /* نسخة قديمة أو فشل --help: نكمل بلا إضافات */
  }
  capsCache.set(key, caps);
  return caps;
}

/**
 * 1.13.4: وسائط إضافية ليوتيوب: yt-dlp الحديث يحتاج JS runtime (node موجود مع البوت)
 * ومكوّن ejs من GitHub لحل تحديات يوتيوب (Sign in to confirm you're not a bot).
 */
export function ytdlpExtraArgsFor(caps = {}, { nodeDir = '' } = {}) {
  const args = [];
  if (caps?.jsRuntime) {
    const dir = nodeDir || path.dirname(process.execPath || 'node');
    args.push('--js-runtimes', `node:${dir}`);
  }
  if (caps?.remoteComponents) args.push('--remote-components', 'ejs:github');
  return args;
}

/** يمسح ذاكرة التحقق (للاختبارات) */
export function clearYtDlpCaches() {
  runnableCache.clear();
  capsCache.clear();
}

/**
 * 1.13.4: يختار أداة yt-dlp شغّالة فعلًا على السيرفر:
 *  1) bin/yt-dlp (النسخة الرسمية glibc) — أو مسار YTDLP_PATH.
 *  2) لو فشل تشغيلها: إعادة تنزيل نظيفة (ملف تالف/ناقص).
 *  3) على لينكس: نسخة musllinux (حاويات Alpine).
 *  4) نسخة zipapp الخفيفة مع python3 إن وجد.
 * وإن فشل الجميع يرمي ytError('binary_unusable', التفاصيل).
 * يرجع { binPath, prefixArgs, statPath?, version, source, installed }.
 */
export async function resolveYtDlp({
  baseDir = process.cwd(),
  env = process.env,
  fetchImpl = globalThis.fetch,
  execFileImpl,
  platform = process.platform,
  arch = process.arch
} = {}) {
  const paths = ytdlpPaths({ baseDir, platform, arch });
  await fs.mkdir(paths.tmpDir, { recursive: true }).catch(() => {});
  const runEnv = ytdlpTmpEnv({ baseDir, env });
  const attempts = [];
  const tryRunner = async (runner, label) => {
    const check = await checkRunnable(runner, { env: runEnv, execFileImpl });
    if (check.ok) return { ...runner, version: check.version };
    attempts.push(`${label}: ${check.detail || check.code || 'failed'}`);
    return null;
  };
  // 1) الموجود أصلًا (أو YTDLP_PATH) — بلا تنزيل إن كان شغّالًا
  try {
    const ensured = await ensureYtDlp({ baseDir, env, fetchImpl, platform, arch });
    const ok = await tryRunner(
      { binPath: ensured.binPath, prefixArgs: [], source: ensured.source, installed: ensured.installed },
      ensured.source === 'env' ? 'env' : 'bin'
    );
    if (ok) return ok;
  } catch (err) {
    attempts.push(`bin: ${err?.detail || err?.code || err?.message || 'failed'}`);
  }
  // 2) إعادة تنزيل نظيفة للملف الرسمي
  try {
    const again = await ensureYtDlp({ baseDir, env, fetchImpl, platform, arch, force: true });
    const ok = await tryRunner({ binPath: again.binPath, prefixArgs: [], source: 'redownload', installed: true }, 'redownload');
    if (ok) return ok;
  } catch (err) {
    attempts.push(`redownload: ${err?.detail || err?.code || err?.message || 'failed'}`);
  }
  // 3) بديل musl (لينكس/Alpine)
  if (platform === 'linux') {
    try {
      const url =
        arch === 'arm64' || arch === 'aarch64'
          ? `${YTDLP_RELEASE_BASE}/yt-dlp_musllinux_aarch64`
          : `${YTDLP_RELEASE_BASE}/yt-dlp_musllinux`;
      await downloadBinaryFile(url, paths.muslPath, { fetchImpl });
      const ok = await tryRunner({ binPath: paths.muslPath, prefixArgs: [], source: 'musl' }, 'musl');
      if (ok) return ok;
    } catch (err) {
      attempts.push(`musl: ${err?.detail || err?.code || err?.message || 'failed'}`);
    }
  }
  // 4) zipapp خفيف مع python3
  try {
    const python = await findPython3({ env: runEnv, execFileImpl });
    if (python) {
      await downloadBinaryFile(YTDLP_ZIPAPP_URL, paths.zipPath, { fetchImpl });
      const ok = await tryRunner(
        { binPath: python, prefixArgs: [paths.zipPath], statPath: paths.zipPath, source: 'zipapp' },
        'zipapp'
      );
      if (ok) return ok;
    } else {
      attempts.push('zipapp: no_python3');
    }
  } catch (err) {
    attempts.push(`zipapp: ${err?.detail || err?.code || err?.message || 'failed'}`);
  }
  throw ytError('binary_unusable', attempts.join(' | ').slice(0, 480));
}

'''

lib_pairs = [
  (
    "export const YTDLP_FORMAT_TTL_MS = 15 * 60 * 1000;",
    "export const YTDLP_FORMAT_TTL_MS = 15 * 60 * 1000;\n/** 1.13.4: نسخة zipapp الخفيفة (تحتاج python3) — بديل ثاني لو فشل تشغيل binary */\nexport const YTDLP_ZIPAPP_URL = `${YTDLP_RELEASE_BASE}/yt-dlp`;"
  ),
  (
    """export function ytdlpPaths({ baseDir = process.cwd(), platform = process.platform } = {}) {
  const dir = path.join(baseDir, 'bin');
  const fileName = platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  return { dir, binPath: path.join(dir, fileName) };
}""",
    """export function ytdlpPaths({ baseDir = process.cwd(), platform = process.platform, arch = process.arch } = {}) {
  const dir = path.join(baseDir, 'bin');
  const fileName = platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  const muslName = arch === 'arm64' || arch === 'aarch64' ? 'yt-dlp-musl-aarch64' : 'yt-dlp-musl';
  return {
    dir,
    binPath: path.join(dir, fileName),
    muslPath: path.join(dir, muslName),
    zipPath: path.join(dir, 'yt-dlp.pyz'),
    tmpDir: path.join(baseDir, 'tmp', 'ytdlp')
  };
}"""
  ),
  (
    "export function classifyYtDlpError(text = '') {",
    LIB_HELPERS + "export function classifyYtDlpError(text = '') {"
  ),
  (
    "    case 'timeout':",
    "    case 'binary_unusable':\n      return 'أداة yt-dlp نزلت لكن ما اشتغلت على السيرفر (غالبًا نظام/معمارية غير مدعومة أو صلاحيات). جرّبنا البديل الخفيف (youtubei.js) وإن فشل بنكمل بالمصادر القديمة.';\n    case 'timeout':"
  ),
  (
    """  const { binPath } = await ensureYtDlp({ baseDir, env, fetchImpl, platform, arch });
  const args = ['-J', '--no-playlist', '--no-warnings', '--skip-download', String(url)];
  const out = await runYtDlp(binPath, args, { timeoutMs, env, execFileImpl });""",
    """  const runEnv = ytdlpTmpEnv({ baseDir, env });
  const runner = await resolveYtDlp({ baseDir, env, fetchImpl, execFileImpl, platform, arch });
  const caps = await probeYtDlpCaps(runner, { env: runEnv, execFileImpl });
  const args = [
    ...(runner.prefixArgs || []),
    ...ytdlpExtraArgsFor(caps),
    '-J',
    '--no-playlist',
    '--no-warnings',
    '--skip-download',
    String(url)
  ];
  const out = await runYtDlp(runner.binPath, args, { timeoutMs, env: runEnv, execFileImpl });"""
  ),
  (
    """    formats: Array.isArray(info?.formats) ? info.formats : [],
    raw: info
  };""",
    """    formats: Array.isArray(info?.formats) ? info.formats : [],
    ytdlpVersion: runner.version || '',
    raw: info
  };"""
  ),
  (
    """export async function downloadFormat({
  binPath,
  url,
  formatId,""",
    """export async function downloadFormat({
  binPath,
  prefixArgs = [],
  extraArgs = [],
  url,
  formatId,"""
  ),
  (
    """    const args = [
      '--no-playlist',
      '--no-warnings',
      '--no-progress',""",
    """    const runEnv = { ...env, TMPDIR: dir, TMP: dir, TEMP: dir };
    const args = [
      ...(prefixArgs || []),
      ...(extraArgs || []),
      '--no-playlist',
      '--no-warnings',
      '--no-progress',"""
  ),
  (
    "    const out = await runYtDlp(binPath, args, { timeoutMs, env, execFileImpl, cwd: dir });",
    "    const out = await runYtDlp(binPath, args, { timeoutMs, env: runEnv, execFileImpl, cwd: dir });"
  )
]
patch('src/lib/ytdlp.js', lib_pairs)

# ---------- src/handler.js ----------
handler_old = """      } else if (interactionId.startsWith('ytfmt:')) {
        // 1.13.0: أزرار جودات يوتيوب (ytfmt:<token>:<index>) → أمر «جودات»
        const value = interactionId.slice(6).replace(/:/g, ' ').trim();
        parsed = {
          isCommand: true,
          rawName: 'جودات',
          name: normalizeArabic('جودات'),
          rest: value,
          args: value ? value.split(/\\s+/).filter(Boolean) : []
        };
      }"""
handler_new = """      } else if (interactionId.startsWith('ytfmt:')) {
        // 1.13.4: أزرار جودات yt-dlp (ytfmt:<token>:<index>) → أمر «تحميل» (أزيل أمر جودات في 1.13.2)
        const value = interactionId.slice(6).replace(/:/g, ' ').trim();
        parsed = {
          isCommand: true,
          rawName: 'تحميل',
          name: normalizeArabic('تحميل'),
          rest: value,
          args: value ? value.split(/\\s+/).filter(Boolean) : []
        };
      }"""
patch('src/handler.js', [(handler_old, handler_new)])

# ---------- src/plugins/downloads.js ----------
dl_old1 = """export function pinterestPinId(link) {
  const m = String(link || '').match(/\\/pin\\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}"""
dl_new1 = """export function pinterestPinId(link) {
  const s = String(link || '');
  // 1.13.4: روابط بينترست الجديدة فيها اسم قبل المعرف: /pin/coffee--12345/ → نأخذ الرقم
  const m = s.match(/\\/pin\\/(?:[^/?#]*--)?(\\d+)/) || s.match(/\\/pin\\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}"""

DL_NEW = r'''/**
 * 1.13.4: يستخرج وسائط بينترست من HTML صفحة البين نفسها (بلا أي API):
 *   - og:video / og:image
 *   - روابط mp4 داخل JSON الصفحة (video_list)
 *   - صور originals من i.pinimg.com
 * يرجع [{ url, type: 'image'|'video', title }].
 */
export function parsePinterestHtml(html) {
  const raw = String(html || '');
  const items = [];
  if (!raw) return items;
  const seen = new Set();
  const decode = (v) =>
    String(v || '')
      .replace(/&amp;/g, '&')
      .replace(/&#x2F;/gi, '/')
      .replace(/\\u002F/gi, '/')
      .replace(/\\\//g, '/')
      .replace(/&quot;/g, '"')
      .trim();
  const meta = (prop) => {
    const a = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i');
    const b = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i');
    return decode(raw.match(a)?.[1] || raw.match(b)?.[1] || '');
  };
  const title = decode(meta('og:title') || raw.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '')
    .replace(/\s+/g, ' ')
    .slice(0, 100);
  const add = (url, type) => {
    const u = decode(url);
    if (!/^https?:\/\//i.test(u) || seen.has(u) || isSocialPageLink(u)) return;
    if (/\.m3u8(?:[?#]|$)/i.test(u)) return;
    const isMedia =
      /\.(?:jpe?g|png|webp|gif|mp4|mov|webm)(?:[?#]|$)/i.test(u) || /(?:pinimg\.com|v\d*\.pinimg)/i.test(u);
    if (!isMedia) return;
    seen.add(u);
    items.push({
      url: u,
      type: type === 'video' || /\.(?:mp4|mov|webm)(?:[?#]|$)/i.test(u) ? 'video' : 'image',
      title
    });
  };
  for (const prop of ['og:video:secure_url', 'og:video:url', 'og:video', 'twitter:player:stream']) {
    const v = meta(prop);
    if (v) {
      add(v, 'video');
      break;
    }
  }
  const img = meta('og:image') || meta('og:image:url') || meta('twitter:image');
  if (img) add(img, 'image');
  for (const m of raw.matchAll(/"url"\s*:\s*"((?:https?:)?(?:\\\/|\/)[^"]+?\.(?:mp4|mov|webm)[^"]*)"/gi)) {
    add(m[1], 'video');
  }
  for (const m of raw.matchAll(/"url"\s*:\s*"(https:(?:\\\/|\/)[^"]*pinimg[^"]*)"/gi)) {
    const u = decode(m[1]);
    if (/\/originals\//i.test(u)) add(u, 'image');
  }
  const videos = items.filter((it) => it.type === 'video');
  const images = items.filter((it) => it.type !== 'video');
  return [...videos, ...images].slice(0, 10);
}

/**
 * 1.13.4: يقرأ صفحة البين مباشرة (يتابع pin.it المختصر) ويستخرج الوسائط بـparsePinterestHtml.
 * لو ما فيه وسائط ووجد معرف بين، يعيد المحاولة على رابط البين الرسمي.
 */
export async function fetchPinterestHtml(link, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const raw = String(link || '').trim();
  if (!raw) return [];
  const headers = {
    'user-agent': UA,
    accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'accept-language': 'ar,en;q=0.8'
  };
  const getPage = async (url) => {
    try {
      const res = await fetchImpl(url, {
        redirect: 'follow',
        headers,
        signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined
      });
      if (!res?.ok) return { html: '', finalUrl: String(res?.url || url) };
      return { html: await res.text(), finalUrl: String(res?.url || url) };
    } catch {
      return { html: '', finalUrl: url };
    }
  };
  const first = await getPage(raw);
  let items = parsePinterestHtml(first.html);
  if (items.length) return items;
  const pinId = pinterestPinId(first.finalUrl) || pinterestPinId(raw);
  if (pinId && !new RegExp(`/pin/${pinId}/?$`).test(first.finalUrl)) {
    const second = await getPage(`https://www.pinterest.com/pin/${pinId}/`);
    items = parsePinterestHtml(second.html);
  }
  return items;
}

'''
dl_anchor = "/** يجلب وسائط بينترست: مصدر nezuko أولًا (بطلب المالك 29 ديسمبر) ثم مورد Pinterest العام (بلا مفتاح) */"
patch('src/plugins/downloads.js', [(dl_old1, dl_new1), (dl_anchor, DL_NEW + dl_anchor)])

# ---------- src/plugins/yuki-11026.js ----------
y_pairs = [
  (
    "import { parseNezukoPinterest, fetchInstagram, resolveInstagramLink } from './downloads.js';",
    "import { parseNezukoPinterest, fetchInstagram, resolveInstagramLink, fetchPinterest as fetchPinterestResource, fetchPinterestHtml } from './downloads.js';"
  ),
  (
    "import { tryYtDlpDownload } from './ytdlp.js';",
    "import { tryYtDlpDownload } from './ytdlp.js';\nimport { fetchVideoInfo } from '../lib/ytdlp.js';"
  ),
  (
    """export async function fetchPinterestMediaItems(link, fetchImpl = fetch) {
  // 1) مصدر nezuko (بطلب المالك 29 ديسمبر)
  const res = await getJson(`${NEZUKO_PIN_API}?url=${encodeURIComponent(link)}`, fetchImpl, 30000);
  const items = res.ok ? parseNezukoPinterest(res.data) : [];
  if (items.length) return items.map((it) => ({ url: it.url, type: it.type, title: it.title || '', author: '' }));
  // 2) الاحتياطي: fare.ink (طريقة YukiBot-MD)
  const fallback = await fetchPinterestDownload(link, fetchImpl).catch(() => null);
  if (fallback?.url) return [{ url: fallback.url, type: fallback.type, title: fallback.title || '', author: fallback.author || '' }];
  return [];
}""",
    """export async function fetchPinterestMediaItems(link, fetchImpl = fetch) {
  // 1) مصدر nezuko (بطلب المالك 29 ديسمبر)
  const res = await getJson(`${NEZUKO_PIN_API}?url=${encodeURIComponent(link)}`, fetchImpl, 30000);
  const items = res.ok ? parseNezukoPinterest(res.data) : [];
  if (items.length) return items.map((it) => ({ url: it.url, type: it.type, title: it.title || '', author: '' }));
  // 2) 1.13.4: صفحة البين نفسها (og:image/og:video + JSON الصفحة) — بلا أي API وتشتغل لما يسقط المزودون
  try {
    const fromPage = await fetchPinterestHtml(link, { fetchImpl });
    if (fromPage.length) {
      return fromPage.map((it) => ({ url: it.url, type: it.type, title: it.title || '', author: '' }));
    }
  } catch {
    /* نكمل بالاحتياطات */
  }
  // 3) 1.13.4: Pinterest resource API (طريقة LoliBot-MD من downloads.js)
  try {
    const viaResource = await fetchPinterestResource(link, { fetchImpl });
    const list = [];
    if (viaResource?.video) list.push({ url: viaResource.video, type: 'video', title: viaResource.title || '', author: '' });
    for (const img of viaResource?.images || []) {
      if (img && !list.some((x) => x.url === img)) list.push({ url: img, type: 'image', title: viaResource.title || '', author: '' });
    }
    if (list.length) return list;
  } catch {
    /* نكمل بالاحتياط */
  }
  // 4) الاحتياطي الأخير: fare.ink (طريقة YukiBot-MD)
  const fallback = await fetchPinterestDownload(link, fetchImpl).catch(() => null);
  if (fallback?.url) return [{ url: fallback.url, type: fallback.type, title: fallback.title || '', author: fallback.author || '' }];
  return [];
}"""
  ),
  (
    """async function downloadPinterest(ctx, link) {
  const items = await fetchPinterestMediaItems(link, ctx.fetchImpl || fetch);
  if (!items.length) return ctx.reply(errFrame('ما قدرت أطلع محتوى بينترست من هذا الرابط.', 'بين'));
  if (items.length === 1) return sendPinterestItem(ctx, items[0]);
  setPinCache(ctx, items);
  return showPinterestPickList(ctx, items);
}""",
    """async function downloadPinterest(ctx, link) {
  const items = await fetchPinterestMediaItems(link, ctx.fetchImpl || fetch);
  if (!items.length) {
    // 1.13.4: آخر حل — yt-dlp يدعم Pinterest (صورة وفيديو) ويعطي رابط الوسائط المباشر
    try {
      const info = await fetchVideoInfo(link, {
        baseDir: ctx?.cfg?.ytdlp?.baseDir || process.cwd(),
        env: ctx.env || process.env,
        fetchImpl: ctx.fetchImpl || fetch
      });
      const usable = (info.formats || []).filter((f) => f && typeof f.url === 'string' && /^https?:\\/\\//i.test(f.url));
      const pick =
        usable.find((f) => Number(f.height || 0) > 0 && Number(f.height) <= 720) ||
        usable.find((f) => String(f.vcodec || 'none') === 'none' && /image|jpg|jpeg|png|webp/i.test(`${f.ext || ''} ${f.mime_type || ''}`)) ||
        usable[0];
      if (pick?.url) {
        const isVideo = /video/i.test(String(pick.vcodec || '')) && String(pick.vcodec || 'none') !== 'none';
        const sent = await send(ctx, isVideo
          ? { video: { url: pick.url }, caption: `📌 بينترست${info.title ? ` — ${truncate(info.title, 60)}` : ''}`, mimetype: 'video/mp4', fileName: 'pin.mp4' }
          : { image: { url: pick.url }, caption: `📌 بينترست${info.title ? ` — ${truncate(info.title, 60)}` : ''}` });
        if (sent) return null;
      }
    } catch (err) {
      ctx.logger?.warn?.({ err: err?.message, code: err?.code }, 'فشل yt-dlp في .بين');
    }
    return ctx.reply(errFrame('ما قدرت أطلع محتوى بينترست من هذا الرابط.', 'بين'));
  }
  if (items.length === 1) return sendPinterestItem(ctx, items[0]);
  setPinCache(ctx, items);
  return showPinterestPickList(ctx, items);
}"""
  )
]
patch('src/plugins/yuki-11026.js', y_pairs)

# ---------- src/plugins/whatsnew.js ----------
wn_old = "    const lines = [\n      `${ORN.star} 1.13.2: yt-dlp صار أمرًا واحدًا"
wn_new = """    const lines = [
      `${ORN.star} 1.13.4: .تحميل يتحقق أن أداة yt-dlp تشتغل فعلًا على السيرفر (--version) ويصلح نفسه تلقائيًا (إعادة تنزيل، نسخة musl، أو zipapp مع python3)، ويعطي يوتيوب JS runtime node + مكوّن ejs لحل تحقق «لست روبوت»`,
      `${ORN.star} 1.13.4: أزرار جودات .تحميل كانت ما تستجيب (كانت تحوّل لأمر .جودات المحذوف) — صارت تنزّل الجودة المختارة مباشرة`,
      `${ORN.star} 1.13.4: بديل يوتيوب بمكتبة youtubei.js (npm خفيفة بلا باينري) لو فشل yt-dlp، وللمالك تظهر رسالة تشخيص قصيرة بخطأ yt-dlp الحقيقي`,
      `${ORN.star} 1.13.4: .بين (بينترست) صار يقرأ صفحة البين مباشرة (og:image/og:video) ويجرب Pinterest resource API وyt-dlp قبل ما يعتذر — لأن API nezuko وfare.ink صاروا ما يردون`,
      `${ORN.star} 1.13.2: yt-dlp صار أمرًا واحدًا"""
patch('src/plugins/whatsnew.js', [(wn_old, wn_new)])
print('ALL PATCHED')
