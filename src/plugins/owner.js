/**
 * ملف: src/plugins/owner.js
 * الوظيفة: أوامر المالك المحمية (تظهر للمالك فقط): بطاقة المطوّر «محمد /
 *         haiderbyte»، التحديث من GitHub، إعادة التشغيل، الإعدادات،
 *         قائمة السماح وقائمة الحظر (بأرقام/جهات)، وعرض القائمتين.
 */

import { DEVELOPER, DIVIDER, kv } from '../lib/frames.js';
import { normalizeArabic, jidUser } from '../lib/text.js';
import { formatUptime, normalizePhone } from '../lib/tools.js';
import { normalizeAccessEntry } from '../data/access.js';
import { isOwner } from '../lib/permissions.js';
import { normalizeToggle } from './ai.js';

/** حدود واجهة GitHub العامة لآخر كوميت في المستودع */
const LATEST_COMMIT_API = 'https://api.github.com/repos/haiderbyte/dazai-whatsapp-bot/commits?per_page=1';

/** يستخرج الجهة المستهدفة من الإشارة/الرد/الرقم/كلمة «المجموعة» */
export function resolveAccessTarget(ctx) {
  if (ctx.mentions?.length) return ctx.mentions[0];
  if (ctx.quotedParticipant) return ctx.quotedParticipant;
  const rest = normalizeArabic(ctx.rest || '');
  if (/(المجموعه|مجموعه|group|المجموعة)/.test(rest)) {
    return ctx.jid;
  }
  for (const token of ctx.args || []) {
    const phone = normalizePhone(token);
    if (phone) return phone;
  }
  return null;
}

/** يعرض قيمة منطقية بشكل واضح */
const onOff = (v) => (v ? '✅ مفعّل' : '❌ متوقف');

export const ownerCommands = [
  {
    id: 'developer',
    name: 'المطور',
    aliases: ['المطور', 'مطور', 'المالك', 'owner', 'creator', 'dev'],
    category: 'owner',
    description: 'بطاقة مطوّر البوت (للمالك فقط)',
    usage: '.المطور',
    ownerOnly: true,
    async run(ctx) {
      return ctx.panel('👨‍💻 مطوّر البوت', [
        kv('الاسم', DEVELOPER.name),
        kv('الحساب', DEVELOPER.handle),
        kv('GitHub', DEVELOPER.github),
        kv('المستودع', DEVELOPER.repo),
        DIVIDER,
        kv('البوت', ctx.cfg.botName),
        kv('النسخة', ctx.cfg.version || '1.0.0'),
        kv('مدة التشغيل', formatUptime(ctx.runtime?.startedAt))
      ], {
        buttons: [
          { id: 'cmd:settings', text: 'الإعدادات' },
          { id: 'cmd:update', text: 'تحديث' }
        ]
      });
    }
  },
  {
    id: 'update',
    name: 'تحديث',
    aliases: ['update', 'gitpull'],
    category: 'owner',
    description: 'جلب أحدث تعديل من مستودع GitHub (للمالك فقط)',
    usage: '.تحديث',
    ownerOnly: true,
    async run(ctx) {
      try {
        const res = await fetch(LATEST_COMMIT_API, {
          headers: { accept: 'application/vnd.github+json', 'user-agent': 'dazai-whatsapp-bot' },
          signal: AbortSignal.timeout(9000)
        });
        if (!res.ok) throw new Error(`GitHub رد ${res.status}`);
        const data = await res.json();
        const latest = Array.isArray(data) ? data[0] : null;
        if (!latest?.sha) throw new Error('ما لقيت كوميتات');
        const msg = String(latest.commit?.message || '').split('\n')[0].slice(0, 120);
        const date = latest.commit?.author?.date || latest.commit?.committer?.date || '';
        return ctx.panel('🔄 أحدث تحديث في المستودع', [
          kv('الرسالة', msg || 'بدون وصف'),
          kv('الوقت', date || 'غير معروف'),
          kv('البصمة', String(latest.sha).slice(0, 7)),
          kv('رابط', latest.html_url || DEVELOPER.repo),
          DIVIDER,
          'للتحديث على السيرفر: git pull ثم إعادة التشغيل',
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
  },
  {
    id: 'restart',
    name: 'اعاده_تشغيل',
    aliases: ['اعادة_تشغيل', 'restart', 'ريستارت'],
    category: 'owner',
    description: 'إعادة تشغيل البوت (للمالك فقط)',
    usage: '.اعاده_تشغيل',
    ownerOnly: true,
    async run(ctx) {
      await ctx.panel('♻️ إعادة تشغيل', ['سأعيد التشغيل الآن…', 'إذا شغّلت البوت بـ pm2/systemd سيرجع تلقائيًا'], {
        buttons: [{ id: 'cmd:menu', text: 'القائمة' }]
      });
      const doRestart = () => {
        try {
          if (typeof ctx.runtime?.restart === 'function') ctx.runtime.restart();
          else process.exit(0);
        } catch {
          process.exit(0);
        }
      };
      setTimeout(doRestart, 1500).unref?.();
      return null;
    }
  },
  {
    id: 'settings',
    name: 'اعدادات',
    aliases: ['الإعدادات', 'الاعدادات', 'إعدادات', 'ضبط', 'setting', 'settings'],
    category: 'owner',
    description: 'عرض/تغيير إعدادات البوت والحماية (للمالك فقط)',
    usage: '.اعدادات | .اعدادات قائمة_السماح تشغيل | .اعدادات تحكم_المجموعات للمشرفين | .اعدادات الذكاء ايقاف',
    ownerOnly: true,
    async run(ctx) {
      const access = ctx.access;
      const cur = access ? access.get() : { whitelist: [], blacklist: [], whitelistEnabled: false, ownerOnlyGroupAdmin: true, imagesOwnerOnly: false };
      const args = ctx.args || [];
      // توحيد النص: تطبيع العربية + تحويل الشرطة السفلية لمسافة (نقبل «قائمة_السماح» و«قائمة السماح»)
      const phrase = args.map((a) => normalizeArabic(a)).join(' ').replace(/_/g, ' ').trim();
      const last = normalizeArabic(args[args.length - 1] || '');
      const keyWhitelist = normalizeArabic('قائمة السماح').replace(/_/g, ' ');
      const keyGroupAdmin = normalizeArabic('تحكم المجموعات').replace(/_/g, ' ');
      const keyAi = normalizeArabic('الذكاء').replace(/_/g, ' ');
      const onWords = ['تشغيل', 'فعل', 'on', 'true', '1'];
      const offWords = ['ايقاف', 'وقف', 'اطفاء', 'off', 'false', '0'];

      if (phrase.startsWith(keyWhitelist) || phrase === 'whitelist') {
        const turnOn = onWords.includes(last);
        const turnOff = offWords.includes(last);
        if (!turnOn && !turnOff) return ctx.reply('الصيغة: .اعدادات قائمة_السماح تشغيل | ايقاف');
        access.setOption('whitelistEnabled', turnOn);
        return ctx.panel('⚙️ الإعدادات', [`قائمة السماح: ${onOff(turnOn)}`]);
      }
      if (phrase.startsWith(keyGroupAdmin) || phrase.startsWith(normalizeArabic('المجموعات'))) {
        const forAdmins = ['للمشرفين', 'المشرفين', 'admins', 'admin'].includes(last);
        const forOwner = ['للمالك', 'المالك', 'owner'].includes(last);
        if (!forAdmins && !forOwner) return ctx.reply('الصيغة: .اعدادات تحكم_المجموعات للمالك | للمشرفين');
        access.setOption('ownerOnlyGroupAdmin', forOwner);
        return ctx.panel('⚙️ الإعدادات', [
          `أوامر إدارة المجموعة: ${forOwner ? 'للمالك فقط 👑' : 'للمالك والمشرفين 🛡️'}`
        ]);
      }
      if (phrase.startsWith(keyAi) || phrase.startsWith(normalizeArabic('ذكاء')) || phrase.startsWith('ai')) {
        const turnOn = onWords.includes(last);
        const turnOff = offWords.includes(last);
        if (!turnOn && !turnOff) return ctx.reply('الصيغة: .اعدادات الذكاء تشغيل | ايقاف');
        ctx.cfg.ai.enabled = turnOn;
        if (typeof ctx.saveConfig === 'function') {
          try {
            ctx.saveConfig();
          } catch {
            // الحفظ غير حرج
          }
        }
        return ctx.panel('⚙️ الإعدادات', [`خدمة الذكاء: ${onOff(turnOn)}`]);
      }

      if (phrase.startsWith(normalizeArabic('كتم المجموعات'))) {
        const turnOn = onWords.includes(last);
        const turnOff = offWords.includes(last);
        if (!turnOn && !turnOff) return ctx.reply('الصيغة: .اعدادات كتم_المجموعات تشغيل | ايقاف');
        access.setOption('muteGroups', turnOn);
        return ctx.panel('⚙️ الإعدادات', [`كتم المجموعات: ${onOff(turnOn)}`]);
      }
      if (phrase.startsWith(normalizeArabic('تفاعل الحالات'))) {
        const turnOn = onWords.includes(last);
        const turnOff = offWords.includes(last);
        if (!turnOn && !turnOff) return ctx.reply('الصيغة: .اعدادات تفاعل_الحالات تشغيل | ايقاف');
        ctx.cfg.statusReact = turnOn;
        if (typeof ctx.saveConfig === 'function') {
          try {
            ctx.saveConfig();
          } catch {
            // الحفظ غير حرج
          }
        }
        return ctx.panel('⚙️ الإعدادات', [`تفاعل الحالات: ${onOff(turnOn)}`]);
      }

      if (phrase.includes(normalizeArabic('حفظ العرض'))) {
        const turnOn = onWords.includes(last);
        const turnOff = offWords.includes(last);
        if (!turnOn && !turnOff) return ctx.reply('الصيغة: .اعدادات حفظ_العرض_مره_واحده تشغيل | ايقاف');
        ctx.cfg.viewOnceAutoSave = turnOn;
        if (typeof ctx.saveConfig === 'function') {
          try {
            ctx.saveConfig();
          } catch {
            // الحفظ غير حرج
          }
        }
        return ctx.panel('⚙️ الإعدادات', [`حفظ العرض مرة واحدة تلقائيًا: ${onOff(turnOn)}`]);
      }
      if (phrase.startsWith(normalizeArabic('عرض الصور'))) {
        const forOwner = ['للمالك', 'المالك', 'owner'].includes(last);
        const forAll = ['للجميع', 'الجميع', 'الكل', 'all', 'everyone'].includes(last);
        if (!forOwner && !forAll) return ctx.reply('الصيغة: .اعدادات عرض_الصور للجميع | للمالك');
        access.setOption('imagesOwnerOnly', forOwner);
        return ctx.panel('⚙️ الإعدادات', [
          `عرض الصور المحفوظة: ${forOwner ? 'للمالك فقط 👑' : 'للجميع 👥'}`
        ]);
      }

      if (phrase && !['عرض', 'show'].includes(phrase)) {
        return ctx.reply('الإعدادات المتاحة: قائمة_السماح | تحكم_المجموعات | الذكاء | كتم_المجموعات | تفاعل_الحالات | حفظ_العرض_مره_واحده | عرض_الصور');
      }

      // عرض لوحة الإعدادات مع أزرار تبديل سريعة
      return ctx.panelList(
        '⚙️ إعدادات البوت',
        [
          kv('قائمة السماح', onOff(cur.whitelistEnabled)),
          kv('أوامر المجموعات', cur.ownerOnlyGroupAdmin ? 'للمالك فقط 👑' : 'للمالك والمشرفين 🛡️'),
          kv('خدمة الذكاء', onOff(ctx.cfg.ai?.enabled)),
          kv('البادئات', (ctx.cfg.prefixes || ['.']).join(' ')),
          kv('كتم المجموعات', onOff(cur.muteGroups)),
          kv('تفاعل الحالات', onOff(ctx.cfg.statusReact)),
          kv('قراءة الرسائل', onOff(ctx.cfg.readReceipts)),
          kv('حفظ العرض مرة واحدة', onOff(ctx.cfg.viewOnceAutoSave)),
          kv('عرض الصور', cur.imagesOwnerOnly ? 'للمالك فقط 👑' : 'للجميع 👥'),
          kv('المحظورون', `${cur.blacklist.length}`),
          kv('المكتومون', `${cur.muted.length}`),
          kv('المسموحون', `${cur.whitelist.length}`),
          kv('رقم البوت', ctx.cfg.phone ? `+${String(ctx.cfg.phone).replace(/\D/g, '')}` : 'غير محدد (BOT_PHONE)')
        ],
        [
          {
            title: 'تبديل سريع',
            rows: [
              {
                id: `set:قائمة_السماح ${cur.whitelistEnabled ? 'ايقاف' : 'تشغيل'}`,
                title: cur.whitelistEnabled ? 'إيقاف قائمة السماح' : 'تشغيل قائمة السماح'
              },
              {
                id: `set:تحكم_المجموعات ${cur.ownerOnlyGroupAdmin ? 'للمشرفين' : 'للمالك'}`,
                title: cur.ownerOnlyGroupAdmin ? 'فتحها للمشرفين' : 'قصرها على المالك'
              },
              {
                id: `set:الذكاء ${ctx.cfg.ai?.enabled ? 'ايقاف' : 'تشغيل'}`,
                title: ctx.cfg.ai?.enabled ? 'إيقاف الذكاء' : 'تشغيل الذكاء'
              },
              {
                id: `set:كتم_المجموعات ${cur.muteGroups ? 'ايقاف' : 'تشغيل'}`,
                title: cur.muteGroups ? 'إلغاء كتم المجموعات' : 'كتم المجموعات'
              },
              {
                id: `set:تفاعل_الحالات ${ctx.cfg.statusReact ? 'ايقاف' : 'تشغيل'}`,
                title: ctx.cfg.statusReact ? 'إيقاف تفاعل الحالات' : 'تشغيل تفاعل الحالات'
              },
              {
                id: `set:حفظ_العرض_مره_واحده ${ctx.cfg.viewOnceAutoSave ? 'ايقاف' : 'تشغيل'}`,
                title: ctx.cfg.viewOnceAutoSave ? 'إيقاف حفظ العرض مرة واحدة' : 'تشغيل حفظ العرض مرة واحدة'
              },
              {
                id: `set:عرض_الصور ${cur.imagesOwnerOnly ? 'للجميع' : 'للمالك'}`,
                title: cur.imagesOwnerOnly ? 'إتاحة الصور للجميع' : 'قصر الصور على المالك'
              }
            ]
          }
        ],
        { buttonText: 'تبديل', listTitle: 'الإعدادات' }
      );
    }
  },
  {
    id: 'allow',
    name: 'سمح',
    aliases: ['السماح', 'allow', 'whitelist_add'],
    category: 'owner',
    description: 'إضافة رقم/عضو/مجموعة إلى قائمة السماح (للمالك فقط)',
    usage: '.سمح 9677xxxxxxxx | .سمح @عضو | .سمح المجموعة',
    ownerOnly: true,
    async run(ctx) {
      if (!ctx.access) return ctx.reply('مخزن الصلاحيات غير متاح.');
      const target = resolveAccessTarget(ctx);
      if (!target) return ctx.reply('حدد جهة: .سمح 9677xxxxxxxx أو رد/أشر على عضو أو .سمح المجموعة');
      const entry = normalizeAccessEntry(target);
      if (!entry) return ctx.reply('رقم أو جهة غير صالحة.');
      if (isOwner(ctx.cfg.owners, entry)) return ctx.reply('هذا رقم المالك، مسموح تلقائيًا.');
      const res = ctx.access.addWhitelist(entry);
      return ctx.panel('✅ قائمة السماح', [`أُضيف: ${res.entry}`, `القائمة الآن: ${ctx.access.get().whitelist.length} جهة`]);
    }
  },
  {
    id: 'block',
    name: 'حظر',
    aliases: ['block', 'blacklist_add'],
    category: 'owner',
    description: 'حظر رقم/عضو/مجموعة من استخدام البوت (للمالك فقط)',
    usage: '.حظر 9677xxxxxxxx | .حظر @عضو | .حظر المجموعة',
    ownerOnly: true,
    async run(ctx) {
      if (!ctx.access) return ctx.reply('مخزن الصلاحيات غير متاح.');
      const target = resolveAccessTarget(ctx);
      if (!target) return ctx.reply('حدد جهة: .حظر 9677xxxxxxxx أو رد/أشر على عضو أو .حظر المجموعة');
      const entry = normalizeAccessEntry(target);
      if (!entry) return ctx.reply('رقم أو جهة غير صالحة.');
      if (isOwner(ctx.cfg.owners, entry)) return ctx.reply('لا يمكن حظر المالك.');
      const res = ctx.access.addBlacklist(entry);
      return ctx.panel('🚫 قائمة الحظر', [`حُظر: ${res.entry}`, `المحظورون الآن: ${ctx.access.get().blacklist.length}`]);
    }
  },
  {
    id: 'unblock',
    name: 'الغاء_حظر',
    aliases: ['الغاء حظر', 'إلغاء_حظر', 'unblock'],
    category: 'owner',
    description: 'إزالة جهة من قائمة الحظر (للمالك فقط)',
    usage: '.الغاء_حظر 9677xxxxxxxx | .الغاء_حظر @عضو',
    ownerOnly: true,
    async run(ctx) {
      const target = resolveAccessTarget(ctx);
      const entry = normalizeAccessEntry(target);
      if (!entry) return ctx.reply('حدد الجهة المطلوب رفع الحظر عنها.');
      const res = ctx.access.removeBlacklist(entry);
      return ctx.panel('✅ رفع الحظر', [res.ok ? `أُزيل من الحظر: ${res.entry}` : `لم يكن في قائمة الحظر: ${res.entry}`]);
    }
  },
  {
    id: 'unallow',
    name: 'الغاء_سماح',
    aliases: ['الغاء سماح', 'إلغاء_سماح', 'unallow'],
    category: 'owner',
    description: 'إزالة جهة من قائمة السماح (للمالك فقط)',
    usage: '.الغاء_سماح 9677xxxxxxxx | .الغاء_سماح @عضو',
    ownerOnly: true,
    async run(ctx) {
      const target = resolveAccessTarget(ctx);
      const entry = normalizeAccessEntry(target);
      if (!entry) return ctx.reply('حدد الجهة المطلوب إزالتها من قائمة السماح.');
      const res = ctx.access.removeWhitelist(entry);
      return ctx.panel('✅ قائمة السماح', [res.ok ? `أُزيل من السماح: ${res.entry}` : `لم يكن في قائمة السماح: ${res.entry}`]);
    }
  },
  {
    id: 'blacklist',
    name: 'قائمه_المحظورين',
    aliases: ['قائمة_المحظورين', 'المحظورين', 'blacklist'],
    category: 'owner',
    description: 'عرض قائمة المحظورين (للمالك فقط)',
    usage: '.قائمه_المحظورين',
    ownerOnly: true,
    async run(ctx) {
      const list = ctx.access ? ctx.access.get().blacklist : [];
      if (!list.length) return ctx.panel('🚫 المحظورون', ['القائمة فارغة'], { buttons: [{ id: 'cmd:settings', text: 'الإعدادات' }] });
      const lines = list.slice(0, 60).map((e, i) => `${i + 1}. ${e.includes('@') ? `جهة ${jidUser(e)}` : `+${e}`}`);
      if (list.length > 60) lines.push(`… و${list.length - 60} أخرى`);
      return ctx.panel(`🚫 المحظورون (${list.length})`, lines, {
        buttons: [{ id: 'cmd:settings', text: 'الإعدادات' }]
      });
    }
  },
  {
    id: 'whitelist',
    name: 'قائمه_المسموحين',
    aliases: ['قائمة_المسموحين', 'المسموحين', 'whitelist'],
    category: 'owner',
    description: 'عرض قائمة المسموحين (للمالك فقط)',
    usage: '.قائمه_المسموحين',
    ownerOnly: true,
    async run(ctx) {
      const list = ctx.access ? ctx.access.get().whitelist : [];
      if (!list.length) return ctx.panel('✅ المسموحون', ['القائمة فارغة'], { buttons: [{ id: 'cmd:settings', text: 'الإعدادات' }] });
      const lines = list.slice(0, 60).map((e, i) => `${i + 1}. ${e.includes('@') ? `جهة ${jidUser(e)}` : `+${e}`}`);
      if (list.length > 60) lines.push(`… و${list.length - 60} أخرى`);
      return ctx.panel(`✅ المسموحون (${list.length})`, lines, {
        buttons: [{ id: 'cmd:settings', text: 'الإعدادات' }]
      });
    }
  },
  {
    id: 'prefix',
    name: 'البادئة',
    aliases: ['بادئه', 'البادئه', 'بادئة', 'بادئة_الاوامر', 'prefix'],
    category: 'owner',
    description: 'عرض/تغيير بادئة الأوامر (مثل . أو ! أو /)',
    usage: '.البادئة . ! /',
    ownerOnly: true,
    async run(ctx) {
      const tokens = String(ctx.rest || '')
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 1 && t.length <= 3)
        .slice(0, 6);
      if (!tokens.length) {
        return ctx.panel('⚙️ البادئة', [
          `البادئات الحالية: ${(ctx.cfg.prefixes || ['.']).join(' ')}`,
          'لتغييرها: .البادئة . ! / (حتى 6 رموز، كل رمز 1-3 أحرف)'
        ]);
      }
      ctx.cfg.prefixes = tokens;
      if (typeof ctx.saveConfig === 'function') {
        try {
          ctx.saveConfig();
        } catch {
          // الحفظ غير حرج
        }
      }
      return ctx.panel('✅ البادئة', [`البادئات الآن: ${ctx.cfg.prefixes.join(' ')}`]);
    }
  },
  {
    id: 'muteGroups',
    name: 'كتم_المجموعات',
    aliases: ['كتم المجموعات', 'كتم_القروبات', 'mute_groups'],
    category: 'owner',
    description: 'كتم البوت في كل المجموعات (تشغيل/إيقاف)',
    usage: '.كتم_المجموعات تشغيل | ايقاف',
    ownerOnly: true,
    async run(ctx) {
      const cur = ctx.access ? ctx.access.get().muteGroups : false;
      const first = ctx.rest || ctx.args?.[0] || '';
      if (!first) {
        return ctx.panel('🔇 كتم المجموعات', [
          `الحالة: ${cur ? '🟢 مكتومة (البوت يتجاهل رسائل المجموعات)' : '🔴 غير مكتومة'}`,
          `للتبديل: .كتم_المجموعات ${cur ? 'ايقاف' : 'تشغيل'}`
        ]);
      }
      const toggle = normalizeToggle(first);
      if (toggle === null) return ctx.reply('الصيغة: .كتم_المجموعات تشغيل | ايقاف');
      if (ctx.access) ctx.access.setOption('muteGroups', toggle);
      return ctx.panel('🔇 كتم المجموعات', [`الحالة: ${toggle ? '🟢 مكتومة' : '🔴 غير مكتومة'}`]);
    }
  },
  {
    id: 'muteNum',
    name: 'كتم_رقم',
    aliases: ['كتم رقم', 'كتم_عضو', 'mute_num', 'mute'],
    category: 'owner',
    description: 'كتم رقم/عضو يتجاهله البوت بلا رد (للمالك فقط)',
    usage: '.كتم_رقم 9677xxxxxxxx | .كتم_رقم @عضو',
    ownerOnly: true,
    async run(ctx) {
      if (!ctx.access) return ctx.reply('مخزن الصلاحيات غير متاح.');
      const target = resolveAccessTarget(ctx);
      if (!target) return ctx.reply('حدد الجهة: .كتم_رقم 9677xxxxxxxx أو رد/أشر على عضو');
      const entry = normalizeAccessEntry(target);
      if (!entry) return ctx.reply('رقم أو جهة غير صالحة.');
      if (isOwner(ctx.cfg.owners, entry)) return ctx.reply('ما يمكن كتم رقم المالك.');
      const res = ctx.access.addMuted(entry);
      return ctx.panel('🔇 كتم رقم', [`تم الكتم: ${res.entry}`, `المكتومون الآن: ${ctx.access.get().muted.length}`]);
    }
  },
  {
    id: 'unmute',
    name: 'الغاء_كتم_رقم',
    aliases: ['الغاء كتم رقم', 'فك_الكتم', 'الغاء_كتم', 'unmute'],
    category: 'owner',
    description: 'إزالة جهة من قائمة الكتم (للمالك فقط)',
    usage: '.الغاء_كتم_رقم 9677xxxxxxxx | .الغاء_كتم_رقم @عضو',
    ownerOnly: true,
    async run(ctx) {
      const target = resolveAccessTarget(ctx);
      const entry = normalizeAccessEntry(target);
      if (!entry) return ctx.reply('حدد الجهة المطلوب فك كتمها.');
      const res = ctx.access.removeMuted(entry);
      return ctx.panel('🔊 فك الكتم', [res.ok ? `أُزيل من الكتم: ${res.entry}` : `لم يكن مكتومًا: ${res.entry}`]);
    }
  },
  {
    id: 'statusReact',
    name: 'تفاعل_الحالات',
    aliases: ['تفاعل الحالات', 'تفاعل_الحاله', 'status_react'],
    category: 'owner',
    description: 'تفاعل تلقائي مع حالات واتساب (تشغيل/إيقاف أو تغيير الإيموجي)',
    usage: '.تفاعل_الحالات تشغيل | ايقاف | 🔥',
    ownerOnly: true,
    async run(ctx) {
      const first = String(ctx.rest || '').trim();
      if (!first) {
        return ctx.panel('👁️ تفاعل الحالات', [
          `الحالة: ${ctx.cfg.statusReact ? '🟢 مفعّل' : '🔴 متوقف'}`,
          `الإيموجي: ${ctx.cfg.statusEmoji || '🔥'}`,
          'للتبديل: .تفاعل_الحالات تشغيل | ايقاف | 🔥'
        ]);
      }
      const toggle = normalizeToggle(first);
      if (toggle !== null) {
        ctx.cfg.statusReact = toggle;
      } else if (first.length <= 8) {
        ctx.cfg.statusEmoji = first;
        ctx.cfg.statusReact = true;
      } else {
        return ctx.reply('الصيغة: .تفاعل_الحالات تشغيل | ايقاف | <إيموجي>');
      }
      if (typeof ctx.saveConfig === 'function') {
        try {
          ctx.saveConfig();
        } catch {
          // الحفظ غير حرج
        }
      }
      return ctx.panel('👁️ تفاعل الحالات', [
        `الحالة: ${ctx.cfg.statusReact ? '🟢 مفعّل' : '🔴 متوقف'}`,
        `الإيموجي: ${ctx.cfg.statusEmoji || '🔥'}`
      ]);
    }
  },
  {
    id: 'readMode',
    name: 'قراءة',
    aliases: ['قراءه', 'القراءة', 'قراءة_الرسائل', 'read', 'read_mode'],
    category: 'owner',
    description: 'تعليم الرسائل كمقروءة تلقائيًا (تشغيل/إيقاف)',
    usage: '.قراءة تشغيل | ايقاف',
    ownerOnly: true,
    async run(ctx) {
      const first = ctx.rest || ctx.args?.[0] || '';
      if (!first) {
        return ctx.panel('📖 قراءة الرسائل', [
          `الحالة: ${ctx.cfg.readReceipts ? '🟢 مفعّل' : '🔴 متوقف'}`,
          `للتبديل: .قراءة ${ctx.cfg.readReceipts ? 'ايقاف' : 'تشغيل'}`
        ]);
      }
      const toggle = normalizeToggle(first);
      if (toggle === null) return ctx.reply('الصيغة: .قراءة تشغيل | ايقاف');
      ctx.cfg.readReceipts = toggle;
      if (typeof ctx.saveConfig === 'function') {
        try {
          ctx.saveConfig();
        } catch {
          // الحفظ غير حرج
        }
      }
      return ctx.panel('📖 قراءة الرسائل', [`الحالة: ${toggle ? '🟢 مفعّل' : '🔴 متوقف'}`]);
    }
  }
];
