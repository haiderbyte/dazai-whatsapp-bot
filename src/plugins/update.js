/**
 * ملف: src/plugins/update.js
 * الوظيفة: أمر «.تحديث» (للمالك فقط) — يسحب آخر كود من GitHub عبر git pull
 *         ثم يثبّت الحزم (npm install) تلقائيًا ثم يعيد تشغيل البوت.
 * 1.11.4: صار يسحب الكود فعليًا (`git pull --ff-only origin main`) — قبل كذا
 *         كان يجيب معلومات آخر كوميت من GitHub API فقط ثم npm install وإعادة
 *         تشغيل بلا تحديث للكود نفسه. لو كان المجلد مو نسخة Git (تنزيل ZIP مثلًا)
 *         يشرح ذلك برسالة عربية بدل ما يفشل بصمت.
 */
import { spawnSync, execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { DEVELOPER, DIVIDER, kv, frame } from '../lib/frames.js';
import { autoRestartBot } from './owner.js';

const execFileAsync = promisify(execFile);

/** حدود واجهة GitHub العامة لآخر كوميت في المستودع (للعرض فقط) */
const LATEST_COMMIT_API = 'https://api.github.com/repos/haiderbyte/dazai-whatsapp-bot/commits?per_page=1';

/** هل يوجد مجلد/ملف .git في مجلد البوت؟ (يعمل للمستودع العادي و worktree) */
function hasGitDir(cwd = process.cwd()) {
  try {
    return existsSync(path.join(cwd, '.git'));
  } catch {
    return false;
  }
}

/**
 * سحب آخر كود من GitHub داخل مجلد البوت.
 * يرجع { ok, changed, upToDate, summary } أو { ok:false, reason, error }
 * حيث reason: not_git | no_git | pull_failed — ولا يرمي استثناء أبدًا.
 */
export async function runGitPull(cwd = process.cwd(), { exec = execFileAsync, timeout = 120000, checkGitDir = hasGitDir } = {}) {
  if (!checkGitDir(cwd)) {
    return { ok: false, reason: 'not_git', error: 'مجلد البوت ليس مستودع Git (لا يوجد .git)' };
  }
  try {
    const res = await exec('git', ['pull', '--ff-only', 'origin', 'main'], {
      cwd,
      timeout,
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024
    });
    const stdout = String(res?.stdout ?? '').trim();
    const stderr = String(res?.stderr ?? '').trim();
    const combined = [stdout, stderr].filter(Boolean).join('\n');
    const upToDate = /already up[ -]to[ -]date/i.test(combined);
    const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const summary = upToDate
      ? ''
      : lines.filter((l) => /file.?s? changed|insertion|deletion|Fast-forward|Updating|Merge made|^create mode|^delete mode/i.test(l)).pop() || lines.pop() || '';
    return {
      ok: true,
      changed: !upToDate,
      upToDate,
      summary: String(summary).slice(0, 200),
      stdout: stdout.slice(0, 1000),
      stderr: stderr.slice(0, 1000)
    };
  } catch (err) {
    const detail = String(err?.stderr || err?.stdout || err?.message || err || '').trim();
    if (err?.code === 'ENOENT') {
      return { ok: false, reason: 'no_git', error: 'git غير مثبت أو غير موجود في PATH' };
    }
    if (/not a git repository/i.test(detail)) {
      return { ok: false, reason: 'not_git', error: detail.slice(0, 300) };
    }
    return { ok: false, reason: 'pull_failed', error: detail.slice(0, 300) };
  }
}

/** سطر عربي قصير لنتيجة git pull يظهر في لوحة .تحديث */
export function describePull(pull) {
  if (!pull) return 'لم تُنفَّذ محاولة السحب';
  if (pull.ok) {
    if (pull.upToDate || pull.changed === false) return 'الكود محدّث مسبقًا — ما فيه جديد ✅';
    return `تم سحب آخر كود من GitHub ✅${pull.summary ? ` (${pull.summary})` : ''}`;
  }
  if (pull.reason === 'not_git') return 'المجلد مو نسخة Git — ما انسحب الكود (نزّل المستودع من جديد أو استخدم git clone)';
  if (pull.reason === 'no_git') return 'git مو مثبّت على السيرفر — ثبّته ثم أعد .تحديث';
  return `تعذّر سحب الكود: ${String(pull.error || 'خطأ غير معروف').slice(0, 120)}`;
}

/**
 * تثبيت حزم npm تلقائيًا قبل إعادة التشغيل.
 * يرجع { ok, status, error } ولا يرمي استثناء أبدًا.
 */
export function runNpmInstall(cwd = process.cwd(), { exec = spawnSync, timeout = 180000 } = {}) {
  try {
    const res = exec('npm', ['install', '--no-audit', '--no-fund'], {
      cwd,
      encoding: 'utf8',
      timeout,
      shell: process.platform === 'win32'
    });
    const status = res?.status ?? null;
    return {
      ok: status === 0,
      status,
      error: res?.error ? String(res.error.message || res.error) : status === 0 ? '' : String(res?.stderr || '').slice(0, 300)
    };
  } catch (err) {
    return { ok: false, status: null, error: String(err?.message || err).slice(0, 300) };
  }
}

export const updateCommand = {
  id: 'update',
  name: 'تحديث',
  aliases: ['update', 'gitpull'],
  category: 'owner',
  description: 'سحب آخر كود من GitHub (git pull) ثم npm install ثم إعادة تشغيل (للمالك فقط)',
  usage: '.تحديث',
  ownerOnly: true,
  async run(ctx) {
    try {
      // معلومات آخر كوميت للعرض فقط — فشل جلبها ما يوقف سحب الكود
      let latest = null;
      try {
        const fetcher = typeof ctx.fetch === 'function' ? ctx.fetch : fetch;
        const res = await fetcher(LATEST_COMMIT_API, {
          headers: { accept: 'application/vnd.github+json', 'user-agent': 'dazai-whatsapp-bot' },
          signal: AbortSignal.timeout(9000)
        });
        if (res?.ok) {
          const data = await res.json();
          latest = Array.isArray(data) ? data[0] : null;
        }
      } catch {
        latest = null;
      }
      const msg = String(latest?.commit?.message || '').split('\n')[0].slice(0, 120);
      const date = latest?.commit?.author?.date || latest?.commit?.committer?.date || '';

      // 1) سحب آخر كود من GitHub فعليًا (git pull origin main)
      const pull = typeof ctx.gitPull === 'function' ? await ctx.gitPull() : await runGitPull();
      const pullLine = describePull(pull);

      // 2) تثبيت الحزم تلقائيًا (npm install)
      const install = typeof ctx.installDeps === 'function' ? await ctx.installDeps() : runNpmInstall();
      const depsLine = install?.ok
        ? 'تم تثبيت الحزم (npm install) ✅'
        : 'تعذّر تثبيت الحزم — نفّذ npm install يدويًا';

      // 3) إعادة التشغيل
      const doRestart = () => {
        try {
          (typeof ctx.restartBot === 'function' ? ctx.restartBot : autoRestartBot)(ctx);
        } catch {
          /* تجاهل */
        }
        setTimeout(() => process.exit(0), 1500);
      };
      if (typeof ctx.scheduleRestart === 'function') ctx.scheduleRestart(doRestart);
      else setTimeout(doRestart, 1800);
      return ctx.panel('🔄 تحديث وإعادة تشغيل', [
        kv('الكود', pullLine),
        kv('الرسالة', msg || 'بدون وصف'),
        kv('الوقت', date || 'غير معروف'),
        kv('البصمة', latest?.sha ? String(latest.sha).slice(0, 7) : 'غير معروف'),
        kv('الحزم', depsLine),
        kv('رابط', latest?.html_url || DEVELOPER.repo),
        DIVIDER,
        'سيُعاد تشغيل البوت تلقائيًا بعد لحظات ✅',
        `النسخة الحالية: ${ctx.cfg.version || '1.0.0'}`
      ], {
        buttons: [{ id: 'cmd:restart', text: '📋 إعادة تشغيل' }]
      });
    } catch (err) {
      return ctx.reply(
        frame('⚠️ تحديث', [
          `تعذّر جلب التحديث: ${String(err?.message || err).slice(0, 120)}`,
          `المستودع: ${DEVELOPER.repo}`
        ])
      );
    }
  }
};
