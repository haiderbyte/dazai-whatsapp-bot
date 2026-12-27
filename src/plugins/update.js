/**
 * ملف: src/plugins/update.js
 * الوظيفة: أمر «.تحديث» (للمالك فقط) — يجلب آخر كوميت من GitHub، يشغّل
 *         npm install تلقائيًا حتى تُثبَّت أي مكتبة جديدة (مثل wa-sticker-formatter
 *         لأمر .ملصق)، ثم يعيد تشغيل البوت. 1.10.16: أُضيف تثبيت الحزم قبل
 *         إعادة التشغيل؛ كان سابقًا يعيد التشغيل فقط فتفشل المكتبات الجديدة.
 */
import { spawnSync } from 'node:child_process';
import { DEVELOPER, DIVIDER, kv } from '../lib/frames.js';
import { autoRestartBot } from './owner.js';

/** حدود واجهة GitHub العامة لآخر كوميت في المستودع */
const LATEST_COMMIT_API = 'https://api.github.com/repos/haiderbyte/dazai-whatsapp-bot/commits?per_page=1';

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
  description: 'جلب أحدث تعديل من مستودع GitHub (للمالك فقط)',
  usage: '.تحديث',
  ownerOnly: true,
  async run(ctx) {
    try {
      const fetcher = typeof ctx.fetch === 'function' ? ctx.fetch : fetch;
      const res = await fetcher(LATEST_COMMIT_API, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'dazai-whatsapp-bot' },
        signal: AbortSignal.timeout(9000)
      });
      if (!res.ok) throw new Error(`GitHub رد ${res.status}`);
      const data = await res.json();
      const latest = Array.isArray(data) ? data[0] : null;
      if (!latest?.sha) throw new Error('ما لقيت كوميتات');
      const msg = String(latest.commit?.message || '').split('\n')[0].slice(0, 120);
      const date = latest.commit?.author?.date || latest.commit?.committer?.date || '';
      // 1.10.16: تثبيت الحزم تلقائيًا (npm install) قبل إعادة التشغيل
      const install = typeof ctx.installDeps === 'function' ? await ctx.installDeps() : runNpmInstall();
      const depsLine = install?.ok
        ? 'تم تثبيت الحزم (npm install) ✅'
        : 'تعذّر تثبيت الحزم — نفّذ npm install يدويًا';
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
        kv('الرسالة', msg || 'بدون وصف'),
        kv('الوقت', date || 'غير معروف'),
        kv('البصمة', String(latest.sha).slice(0, 7)),
        kv('الحزم', depsLine),
        kv('رابط', latest.html_url || DEVELOPER.repo),
        DIVIDER,
        'سيُعاد تشغيل البوت تلقائيًا بعد لحظات ✅',
        `النسخة الحالية: ${ctx.cfg.version || '1.0.0'}`
      ], {
        buttons: [{ id: 'cmd:restart', text: 'إعادة تشغيل' }]
      });
    } catch (err) {
      return ctx.reply(
        `╭༺═━━━⌬〔 ✦ ⚠️ تحديث ✦ 〕⌬━━━═༻╮\n┃ • تعذّر جلب التحديث: ${String(err?.message || err).slice(0, 120)}\n┃ • المستودع: ${DEVELOPER.repo}\n╰༺═━━━⌬〔 ↗ محمد • haiderbyte ↙ 〕⌬━━━═༻╯`
      );
    }
  }
};
