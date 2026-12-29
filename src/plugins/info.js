/**
 * ملف: src/plugins/info.js
 * الوظيفة: أمر «.معلومات» (1.10.15) — معلومات البوت: عدد الدردشات
 *         والمجموعات والخاصة، وقت التنفيذ، المعالج (CPU)، RAM النظام،
 *         وذاكرة العملية process.memoryUsage بإطار البوت وبلا روابط خارجية.
 */
import os from 'node:os';
import { DIVIDER, BRAND } from '../lib/frames.js';
import { formatUptime } from '../lib/tools.js';
import { formatNumber } from '../lib/text.js';

/** يحوّل عدد بايتات إلى نص مقروء (B / KB / MB / GB / TB) */
export function formatBytes(bytes, decimals = 2) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const value = n / 1024 ** i;
  const fixed = i === 0 ? Math.round(value) : Number(value.toFixed(decimals));
  return `${fixed} ${units[i]}`;
}

export async function buildBotInfoLines(ctx) {
  const runtime = ctx.runtime || {};
  const sock = ctx.sock || {};
  const seenChats = new Set();
  const storeChats = sock?.store?.chats;
  if (storeChats && typeof storeChats === 'object') {
    for (const jid of Object.keys(storeChats)) if (jid) seenChats.add(jid);
  }
  if (runtime.chats && typeof runtime.chats[Symbol.iterator] === 'function') {
    for (const jid of runtime.chats) if (jid) seenChats.add(jid);
  }
  const groupJids = new Set([...seenChats].filter((j) => String(j).endsWith('@g.us')));
  if (typeof sock.groupFetchAllParticipating === 'function') {
    try {
      let timer = null;
      const timeout = new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), 2000);
        if (typeof timer?.unref === 'function') timer.unref();
      });
      const groups = await Promise.race([sock.groupFetchAllParticipating(), timeout]);
      if (timer) clearTimeout(timer);
      if (groups && typeof groups === 'object') {
        for (const jid of Object.keys(groups)) {
          if (jid) {
            groupJids.add(jid);
            seenChats.add(jid);
          }
        }
      }
    } catch {
      // نكمل بالعدّ من الذاكرة
    }
  }
  const groupsCount = groupJids.size;
  const totalChats = seenChats.size;
  const privateCount = Math.max(0, totalChats - groupsCount);

  const mem = process.memoryUsage();
  const totalRam = os.totalmem();
  const freeRam = os.freemem();
  const usedRam = Math.max(0, totalRam - freeRam);
  const cpus = os.cpus() || [];
  const load = typeof os.loadavg === 'function' ? os.loadavg()[0] : 0;
  const execMs = Math.max(0, Date.now() - (ctx.receivedAt || Date.now()));

  return [
    `${BRAND} • ${ctx.cfg?.botName || 'دزاري'} — ${ctx.cfg?.version || '1.0.0'}`,
    `⚡ الاتصال: ${runtime.connected ? 'متصل ✅' : 'غير متصل ❌'}`,
    `⏱️ التشغيل: ${formatUptime(runtime.startedAt)}`,
    DIVIDER,
    `💬 الدردشات: ${formatNumber(totalChats)}`,
    `👥 المجموعات: ${formatNumber(groupsCount)}`,
    `👤 الخاصة: ${formatNumber(privateCount)}`,
    `🚀 وقت التنفيذ: ${formatNumber(execMs)} مللي ثانية`,
    DIVIDER,
    `🖥️ المعالج: ${cpus.length || 1} نواة${cpus[0]?.model ? ` — ${String(cpus[0].model).slice(0, 30)}` : ''}`,
    `📈 حمل المعالج: ${Number(load).toFixed(2)}`,
    `🧠 RAM النظام: ${formatBytes(usedRam)} مستخدم من ${formatBytes(totalRam)}`,
    `💾 ذاكرة العملية: ${formatBytes(mem.rss)} (هيب ${formatBytes(mem.heapUsed)} / ${formatBytes(mem.heapTotal)})`,
    `🟢 RAM المتاحة: ${formatBytes(freeRam)}`,
    `⚙️ Node: ${process.version}`
  ];
}

export const infoCommand = {
  id: 'info',
  name: 'معلومات',
  aliases: ['عن_البوت', 'info', 'botinfo', 'infobot'],
  category: 'tools',
  description: 'معلومات البوت: المحادثات والمجموعات والخاصة، وقت التنفيذ، المعالج والذاكرة',
  usage: '.معلومات',
  async run(ctx) {
    const lines = await buildBotInfoLines(ctx);
    return ctx.panel('ℹ️ معلومات البوت', lines, {
      buttons: [
        { id: 'cmd:help', text: '📋 المساعدة' },
        { id: 'cmd:menu', text: '📋 الأوامر' }
      ]
    });
  }
};
