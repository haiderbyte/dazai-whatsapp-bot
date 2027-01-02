/**
 * ملف: src/lib/ytdlp.js
 * الوظيفة (1.13.0): دعم yt-dlp في البوت:
 *   - ينزّل أداة yt-dlp المستقلة الرسمية (Linux x64 من إصدارات GitHub) إلى bin/
 *     أول استخدام مع chmod +x، ويتذكر أنها موجودة بعدها.
 *   - يقرأ جودات الفيديو (فيديو بملف واحد حتى 720p + صوت m4a منفصل) بلا دمج،
 *     ولا ينزّل ffmpeg؛ إن غاب ffmpeg نتجاهل الجودات التي تحتاج دمجًا.
 *   - ينزّل الجودة المختارة إلى مجلد مؤقت مع مهلة ثم ينظّف المجلد دائمًا.
 *   - رسائل أخطاء عربية موحّدة (ytdlpErrorMessage).
 */
import { execFile as nodeExecFile } from 'node:child_process';
import { promises as fs, constants as fsConstants } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const YTDLP_INFO_TIMEOUT_MS = 90_000;
export const YTDLP_DOWNLOAD_TIMEOUT_MS = 240_000;
export const YTDLP_MAX_SEND_BYTES = 64 * 1024 * 1024;
export const YTDLP_RELEASE_BASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download';
export const YTDLP_FORMAT_TTL_MS = 15 * 60 * 1000;
/** 1.13.4: نسخة zipapp الخفيفة (تحتاج python3) — بديل ثاني لو فشل تشغيل binary */
export const YTDLP_ZIPAPP_URL = `${YTDLP_RELEASE_BASE}/yt-dlp`;

/** صيغة الاختيار الافتراضية لفيديو بملف واحد حتى 720p (بلا دمج) */
export const DEFAULT_VIDEO_FORMAT = 'best[height<=720][ext=mp4]/best[height<=720]/best';
/** صيغة الصوت الافتراضية (m4a) */
export const DEFAULT_AUDIO_FORMAT = 'bestaudio[ext=m4a]/bestaudio/best';

/** اسم ملف yt-dlp المستقل حسب النظام والمعمارية (من إصدارات GitHub الرسمية) */
export function ytdlpAssetName(platform = process.platform, arch = process.arch) {
  if (platform === 'win32') return 'yt-dlp.exe';
  if (platform === 'darwin') return 'yt-dlp_macos';
  if (platform === 'linux') {
    if (arch === 'arm64' || arch === 'aarch64') return 'yt-dlp_linux_aarch64';
    if (arch === 'arm') return 'yt-dlp_linux_armv7l';
    return 'yt-dlp_linux';
  }
  return 'yt-dlp_linux';
}

/** رابط التنزيل الرسمي لملف yt-dlp المستقل */
export function ytdlpDownloadUrl(platform = process.platform, arch = process.arch) {
  return `${YTDLP_RELEASE_BASE}/${ytdlpAssetName(platform, arch)}`;
}

/** مسارات الأداة داخل مجلد البوت (bin/yt-dlp) */
export function ytdlpPaths({ baseDir = process.cwd(), platform = process.platform, arch = process.arch } = {}) {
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
}

/** خطأ موحّد برمز عربي (code) وتفاصيل قصيرة للتشخيص */
export function ytError(code, detail) {
  const e = new Error(code);
  e.code = code;
  if (detail) e.detail = String(detail).slice(0, 500);
  return e;
}

let installPromise = null;

/**
 * يتأكد من وجود الأداة: مسار مخصص في YTDLP_PATH/YTDLP_BIN، أو bin/yt-dlp،
 * وإلا ينزّلها من إصدارات GitHub الرسمية مرة واحدة (مع dedupe للمحاولات المتزامنة).
 */
export async function ensureYtDlp({
  baseDir = process.cwd(),
  env = process.env,
  fetchImpl = globalThis.fetch,
  platform = process.platform,
  arch = process.arch,
  force = false
} = {}) {
  const override = String(env?.YTDLP_PATH || env?.YTDLP_BIN || '').trim();
  if (override && !force) {
    try {
      await fs.access(override, fsConstants.X_OK);
      return { binPath: override, installed: false, source: 'env' };
    } catch {
      /* المسار المخصص غير صالح — نكمل بالبحث في bin/ */
    }
  }
  const { dir, binPath } = ytdlpPaths({ baseDir, platform });
  if (!force) {
    try {
      const st = await fs.stat(binPath);
      if (st.isFile() && st.size > 1024) {
        await fs.chmod(binPath, 0o755).catch(() => {});
        return { binPath, installed: false, source: 'bin' };
      }
    } catch {
      /* غير موجود — ننزّله أول مرة */
    }
  }
  if (installPromise && !force) return installPromise;
  const task = (async () => {
    await fs.mkdir(dir, { recursive: true });
    const url = String(env?.YTDLP_URL || ytdlpDownloadUrl(platform, arch));
    let res;
    try {
      const signal =
        typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(YTDLP_DOWNLOAD_TIMEOUT_MS) : undefined;
      res = await fetchImpl(url, {
        redirect: 'follow',
        headers: { 'user-agent': 'dazai-whatsapp-bot/1.13' },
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
    const tmp = `${binPath}.download-${process.pid}`;
    await fs.writeFile(tmp, buf, { mode: 0o755 });
    await fs.rename(tmp, binPath);
    await fs.chmod(binPath, 0o755).catch(() => {});
    return { binPath, installed: true, source: 'download', bytes: buf.length };
  })();
  installPromise = task;
  try {
    return await task;
  } finally {
    if (installPromise === task) installPromise = null;
  }
}

/** يصنّف رسالة خطأ yt-dlp إلى رمز موحّد */
/** 1.13.4: بيئة تشغيل yt-dlp مع مجلد استخراج مؤقت داخل مجلد البوت (يتجنب /tmp noexec أو الممتلئ) */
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

export function classifyYtDlpError(text = '') {
  const s = String(text || '');
  if (/larger than max-filesize|File is larger than max/i.test(s)) return 'too_big';
  if (/Requested format is not available/i.test(s)) return 'format_unavailable';
  if (/ffmpeg|ffprobe/i.test(s) && /not installed|not found|not available/i.test(s)) return 'ffmpeg_missing';
  if (/Private video/i.test(s)) return 'private';
  if (/Video unavailable|This video is unavailable|has been removed/i.test(s)) return 'unavailable';
  if (/Sign in to confirm|not a bot|confirm your age|age[- ]restricted/i.test(s)) return 'restricted';
  if (/Unsupported URL|is not a valid URL/i.test(s)) return 'unsupported';
  if (/HTTP Error 404|404: Not Found/i.test(s)) return 'not_found';
  if (/HTTP Error 403|403: Forbidden/i.test(s)) return 'forbidden';
  return 'failed';
}

/** رسالة عربية واضحة لكل رمز خطأ */
export function ytdlpErrorMessage(err) {
  const code = typeof err === 'string' ? err : err?.code;
  switch (code) {
    case 'install_failed':
      return 'تعذّر تنزيل أداة يوتيوب (yt-dlp) أول مرة — تأكد من الإنترنت والمساحة في السيرفر وجرّب ثاني.';
    case 'binary_unusable':
      return 'أداة yt-dlp نزلت لكن ما اشتغلت على السيرفر (غالبًا نظام/معمارية غير مدعومة أو صلاحيات). جرّبنا البديل الخفيف (youtubei.js) وإن فشل بنكمل بالمصادر القديمة.';
    case 'timeout':
      return 'التنزيل تأخر أكثر من اللازم ووقفناه. جرّب جودة أقل أو بعد شوي.';
    case 'unavailable':
      return 'الفيديو غير متاح أو محذوف.';
    case 'private':
      return 'الفيديو خاص وما يمكن تحميله.';
    case 'restricted':
      return 'الفيديو مقيّد (عمر أو تحقق من المتصفح). جرّب بعد شوي أو جودة ثانية.';
    case 'unsupported':
      return 'الرابط مو مدعوم.';
    case 'format_unavailable':
      return 'الجودة المطلوبة مو متاحة لهذا الفيديو. أعد إرسال .جودات واختر جودة ثانية.';
    case 'ffmpeg_missing':
      return 'هذه الجودة تحتاج دمج صوت وفيديو (ffmpeg) وهو غير متاح على السيرفر — اختر جودة بملف واحد.';
    case 'not_found':
      return 'الرابط ما وُجد (404). تأكد من الرابط.';
    case 'forbidden':
      return 'يوتيوب رفض الطلب (403). جرّب بعد شوي أو رابطًا ثاني.';
    case 'too_big':
      return 'الملف أكبر من 64 ميجا وواتساب ما يقبل إرساله — أرسلنا لك رابط التحميل بدلًا منه.';
    case 'empty_file':
      return 'ما نزل ملف من الفيديو. جرّب جودة ثانية.';
    case 'bad_input':
      return 'اكتب رابطًا صحيحًا يبدأ بـ https://';
    default:
      return 'تعذّر التحميل من يوتيوب حاليًا، جرّب رابطًا آخر أو بعد شوي.';
  }
}

/** يشغّل ملفًا تنفيذيًا مع مهلة ويرجع { stdout, stderr } أو يرمي خطأ برمز موحّد */
export function runExecFile(execFileImpl, binPath, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const fn = typeof execFileImpl === 'function' ? execFileImpl : nodeExecFile;
    fn(binPath, args, opts, (err, stdout, stderr) => {
      if (err) {
        const killed =
          err.killed ||
          err.signal === 'SIGKILL' ||
          err.code === 'ETIMEDOUT' ||
          /timed out/i.test(String(err.message || ''));
        if (killed) {
          reject(ytError('timeout', String(stderr || err.message || '').slice(-300)));
          return;
        }
        const text = `${stderr || ''}\n${err.message || ''}`;
        reject(ytError(classifyYtDlpError(text), text.trim().slice(-400)));
        return;
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

/** يشغّل yt-dlp بوسائط مع مهلة */
export async function runYtDlp(binPath, args, { timeoutMs = YTDLP_INFO_TIMEOUT_MS, env = process.env, execFileImpl, cwd } = {}) {
  return runExecFile(execFileImpl, binPath, args, {
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
    env,
    ...(cwd ? { cwd } : {})
  });
}

/** هل ffmpeg متاح على السيرفر؟ (لا ننزّله؛ نكتفي بالجودات بملف واحد إن غاب) */
export async function hasFfmpeg({ env = process.env, execFileImpl } = {}) {
  try {
    await runExecFile(execFileImpl, env?.FFMPEG_PATH || 'ffmpeg', ['-version'], {
      timeout: 3000,
      windowsHide: true,
      env
    });
    return true;
  } catch {
    return false;
  }
}

/** حجم مقروء بالعربية (12.3 MB) */
export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** مدة الفيديو بصيغة m:ss أو h:mm:ss */
export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (!s) return '';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

/** حجم الصيغة من yt-dlp (filesize ثم filesize_approx ثم تقدير من tbr×المدة) */
export function formatSizeOf(f, duration = 0) {
  const direct = Number(f?.filesize || 0);
  if (Number.isFinite(direct) && direct > 0) return { bytes: direct, approx: false };
  const approx = Number(f?.filesize_approx || 0);
  if (Number.isFinite(approx) && approx > 0) return { bytes: approx, approx: true };
  const tbr = Number(f?.tbr || 0);
  const dur = Number(duration || 0);
  if (tbr > 0 && dur > 0) return { bytes: Math.round(((tbr * 1000) / 8) * dur), approx: true };
  return null;
}

/**
 * يختار الجودات القابلة للإرسال من معلومات yt-dlp:
 *   - فيديو بملف واحد (فيديو+صوت) mp4 حتى 720p، الأعلى جودة لكل ارتفاع.
 *   - صوت فقط m4a (أو أفضل صوت متاح إن لم يوجد m4a).
 *   - إن لم يوجد أي ملف واحد وffmpeg متاح: خيار «أفضل جودة» مدموج.
 * يعيد قائمة محدودة (≤9) لتظهر كأزرار.
 */
export function pickFormats(info, { ffmpegAvailable = false } = {}) {
  const raw = Array.isArray(info?.formats) ? info.formats : [];
  const duration = Number(info?.duration || 0);
  const usable = raw.filter((f) => {
    if (!f || typeof f !== 'object' || !f.format_id) return false;
    const note = `${f.format_note || ''} ${f.ext || ''} ${f.protocol || ''}`.toLowerCase();
    if (/storyboard|mhtml/.test(note)) return false;
    return true;
  });
  const entries = [];
  const progressive = usable.filter(
    (f) =>
      String(f.vcodec || 'none') !== 'none' &&
      String(f.acodec || 'none') !== 'none' &&
      Number(f.height || 0) > 0 &&
      Number(f.height) <= 720
  );
  const bestByHeight = new Map();
  for (const f of progressive) {
    const h = Number(f.height);
    const score = Number(f.tbr || 0) + Number(f.filesize || f.filesize_approx || 0) / 1e9;
    const prev = bestByHeight.get(h);
    if (!prev || score > prev.score) bestByHeight.set(h, { f, score });
  }
  for (const h of [...bestByHeight.keys()].sort((a, b) => b - a)) {
    const f = bestByHeight.get(h).f;
    const size = formatSizeOf(f, duration);
    entries.push({
      kind: 'video',
      label: `${h}p`,
      formatId: String(f.format_id),
      ext: /mp4/i.test(String(f.ext || '')) ? 'mp4' : String(f.ext || 'mp4'),
      height: h,
      filesize: size?.bytes || null,
      approxSize: Boolean(size?.approx),
      merged: false
    });
  }
  if (!entries.some((e) => e.kind === 'video') && ffmpegAvailable) {
    entries.push({
      kind: 'video',
      label: 'أفضل جودة',
      formatId:
        'bestvideo[ext=mp4][height<=720]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/best[height<=720]/best',
      ext: 'mp4',
      height: 720,
      filesize: null,
      approxSize: false,
      merged: true
    });
  }
  const audioOnly = usable.filter(
    (f) => String(f.vcodec || 'none') === 'none' && String(f.acodec || 'none') !== 'none'
  );
  const m4a = audioOnly.filter((f) => /m4a|mp4/i.test(String(f.ext || '')));
  const pool = m4a.length ? m4a : audioOnly;
  let audioPick = null;
  let audioScore = -1;
  for (const f of pool) {
    const score = Number(f.abr || f.tbr || 0);
    if (score > audioScore) {
      audioScore = score;
      audioPick = f;
    }
  }
  if (audioPick) {
    const size = formatSizeOf(audioPick, duration);
    const isM4a = /m4a|mp4/i.test(String(audioPick.ext || ''));
    entries.push({
      kind: 'audio',
      label: isM4a ? 'صوت m4a' : `صوت ${String(audioPick.ext || '').trim()}`.trim(),
      formatId: String(audioPick.format_id),
      ext: isM4a ? 'm4a' : String(audioPick.ext || 'm4a'),
      height: 0,
      filesize: size?.bytes || null,
      approxSize: Boolean(size?.approx),
      merged: false
    });
  }
  return entries.slice(0, 9);
}

/** نص زر قصير للجودة مع الحجم (≤24 حرفًا مع الإيموجي) */
export function formatEntryLabel(entry) {
  const size = entry?.filesize ? `${entry.approxSize ? '~' : ''}${formatBytes(entry.filesize)}` : '';
  return `${entry?.label || 'جودة'}${size ? ` · ${size}` : ''}`.slice(0, 24);
}

const formatCache = new Map();

/** رمز قصير لقائمة جودات مخزّنة (يُستخدم في معرّف الزر) */
export function makeFormatToken() {
  return crypto.randomBytes(4).toString('hex');
}

/** يخزّن رابطًا وجوداته ويُرجع رمزًا للاختيار (صالح 15 دقيقة) */
export function storeFormatSelection(data) {
  const token = makeFormatToken();
  formatCache.set(token, { at: Date.now(), ...data });
  while (formatCache.size > 200) formatCache.delete(formatCache.keys().next().value);
  return token;
}

/** يجلب اختيار الجودات بالرمز أو null إن انتهت صلاحيته/ما وُجد */
export function getFormatSelection(token, now = Date.now()) {
  const key = String(token || '').toLowerCase();
  const hit = formatCache.get(key);
  if (!hit) return null;
  if (now - hit.at > YTDLP_FORMAT_TTL_MS) {
    formatCache.delete(key);
    return null;
  }
  return hit;
}

export function clearFormatCache() {
  formatCache.clear();
}

/** يجلب معلومات الفيديو عبر yt-dlp (-J) بعد التأكد من الأداة */
export async function fetchVideoInfo(
  url,
  {
    baseDir = process.cwd(),
    env = process.env,
    fetchImpl = globalThis.fetch,
    execFileImpl,
    platform = process.platform,
    arch = process.arch,
    timeoutMs = YTDLP_INFO_TIMEOUT_MS
  } = {}
) {
  const runEnv = ytdlpTmpEnv({ baseDir, env });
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
  const out = await runYtDlp(runner.binPath, args, { timeoutMs, env: runEnv, execFileImpl });
  let info;
  try {
    info = JSON.parse(String(out.stdout || '').trim());
  } catch {
    throw ytError('failed', 'bad_json');
  }
  if (info?.entries && !info.formats) info = Array.isArray(info.entries) ? info.entries[0] : info;
  return {
    id: info?.id || '',
    title: String(info?.title || '').trim().slice(0, 120),
    duration: Number(info?.duration || 0),
    uploader: String(info?.uploader || info?.channel || '').trim().slice(0, 60),
    webpageUrl: String(info?.webpage_url || url),
    formats: Array.isArray(info?.formats) ? info.formats : [],
    ytdlpVersion: runner.version || '',
    raw: info
  };
}

/**
 * ينزّل جودة محددة إلى مجلد مؤقت داخل tmpRoot ثم يقرأ الملف ويرجعه
 * { buffer, fileName, ext, bytes }، وينظّف المجلد المؤقت دائمًا (نجاحًا أو فشلًا).
 */
export async function downloadFormat({
  binPath,
  prefixArgs = [],
  extraArgs = [],
  url,
  formatId,
  timeoutMs = YTDLP_DOWNLOAD_TIMEOUT_MS,
  env = process.env,
  execFileImpl,
  tmpRoot = os.tmpdir(),
  maxBytes = YTDLP_MAX_SEND_BYTES
} = {}) {
  const dir = await fs.mkdtemp(path.join(tmpRoot, 'dazai-yt-'));
  try {
    const runEnv = { ...env, TMPDIR: dir, TMP: dir, TEMP: dir };
    const args = [
      ...(prefixArgs || []),
      ...(extraArgs || []),
      '--no-playlist',
      '--no-warnings',
      '--no-progress',
      '--no-mtime',
      '-f',
      String(formatId),
      '--max-filesize',
      `${Math.max(1, Math.floor(maxBytes / (1024 * 1024)))}M`,
      '-o',
      path.join(dir, 'media.%(ext)s'),
      String(url)
    ];
    const out = await runYtDlp(binPath, args, { timeoutMs, env: runEnv, execFileImpl, cwd: dir });
    const names = await fs.readdir(dir).catch(() => []);
    const files = [];
    for (const name of names) {
      if (name.endsWith('.part') || name.endsWith('.ytdl')) continue;
      const p = path.join(dir, name);
      const st = await fs.stat(p).catch(() => null);
      if (st?.isFile() && st.size > 0) files.push({ p, name, size: st.size });
    }
    if (!files.length) {
      const text = `${out?.stdout || ''}\n${out?.stderr || ''}`;
      throw ytError(/larger than max-filesize|File is larger than max/i.test(text) ? 'too_big' : 'empty_file');
    }
    files.sort((a, b) => b.size - a.size);
    const file = files[0];
    if (file.size > maxBytes) throw ytError('too_big');
    const buffer = await fs.readFile(file.p);
    const ext = path.extname(file.name).replace(/^\./, '').toLowerCase() || 'mp4';
    return { buffer, fileName: file.name, ext, bytes: file.size };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
