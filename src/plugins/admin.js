/**
 * ملف: src/plugins/admin.js
 * الوظيفة: أوامر إدارة المجموعة (للمالك فقط افتراضيًا، أو للمشرفين إذا فتحها
 *         المالك من «.اعدادات»): الترحيب، منع الروابط، كشف المحذوف، قفل/فتح،
 *         ترقية/تنزيل، إضافة عضو، رابط المجموعة، معلوماتها، منشن الكل،
 *         تحذير/عرض التحذيرات، طرد، وتصفير التحذيرات.
 * كل الردود بإطارات مزخرفة وأزرار تفاعلية حيث يناسب.
 */

import { frame, DIVIDER, kv } from '../lib/frames.js';
import { normalizeArabic, extractTargetJid, formatNumber, jidUser } from '../lib/text.js';
import { isGroupAdmin, sameUser } from '../lib/permissions.js';
import { normalizeToggle } from './ai.js';
import { normalizePhone } from '../lib/tools.js';

const statusText = (on) => (on ? '✅ مفعّل' : '❌ متوقف');
const mention = (jid) => `@${jidUser(jid)}`;

/** صلاحيات أوامر الإدارة: مجموعات فقط + adminOnly (يفحصها الهاندلر) */
const adminGuard = {
  groupOnly: true,
  adminOnly: true
};

/** يستخرج العضو المستهدف من الإشارة/الرد */
function targetOf(ctx) {
  return extractTargetJid({
    mentioned: ctx.mentions,
    quotedParticipant: ctx.quotedParticipant,
    sender: ctx.sender
  });
}

/**
 * إشارات أعضاء المجموعة متوافقة مع Baileys 7.3 و@lid:
 * كل عضو في GroupParticipant له phoneNumber@s.whatsapp.net وlid@ وid (وقد يكون id نفسه @lid).
 * المعرّف الذي يُكتب في نص الرسالة (@<رقم>) لازم يكون نفسه في mentions حتى يترجمه واتساب
 * إلى اسم بدل طباعة رقم LID خام؛ فنفضّل phoneNumber لأنه اللي يعرفه واتساب باسم جهة الاتصال،
 * ثم lid ثم id. ترجع عناصر بلا تكرار: { jid, user, lid, phone, id, admin }.
 */
export function participantMentions(metadata) {
  const list = metadata?.participants || [];
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    const p = typeof raw === 'string' ? { id: raw } : raw || {};
    const candidates = [p.phoneNumber, p.lid, p.id, p.jid].filter(Boolean).map(String);
    const jid = candidates.find((c) => /@s\.whatsapp\.net$/i.test(c)) || candidates[0] || '';
    if (!jid) continue;
    const keys = new Set(candidates.map((c) => jidUser(c)).filter(Boolean));
    if (!keys.size) continue;
    if ([...keys].some((k) => seen.has(k))) continue;
    for (const k of keys) seen.add(k);
    out.push({
      jid,
      user: jidUser(jid),
      id: p.id ? String(p.id) : null,
      lid: p.lid ? String(p.lid) : (/@lid$/i.test(jid) ? jid : null),
      phone: /@s\.whatsapp\.net$/i.test(jid) ? jid : null,
      admin: p.admin || (p.isAdmin ? 'admin' : null) || (p.isSuperAdmin ? 'superadmin' : null)
    });
  }
  return out;
}

/** كل معرّفات أعضاء المجموعة من بيانات المجموعة */
function participantIds(ctx) {
  return participantMentions(ctx.metadata).map((m) => m.jid);
}

/** يقسّم قائمة الإشارات إلى دفعات حتى لا تتجاوز الرسالة حدود واتساب */
export function chunkMentions(mentions = [], maxPerChunk = 40) {
  const size = Math.max(1, Number(maxPerChunk) || 40);
  const chunks = [];
  for (let i = 0; i < mentions.length; i += size) chunks.push(mentions.slice(i, i + size));
  return chunks;
}

export const adminCommands = [
  {
    id: 'welcome',
    name: 'ترحيب',
    aliases: ['الترحيب', 'welcome'],
    category: 'admin',
    description: 'تشغيل/إيقاف رسالة الترحيب وتعديل نصها',
    usage: '.ترحيب تشغيل | .ترحيب ايقاف | .ترحيب نص أهلًا {name}',
    ...adminGuard,
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const first = ctx.args[0];
      const rest = ctx.rest;
      if (!first) {
        const p = ctx.cfg.prefixes[0];
        return ctx.panel('👋 الترحيب', [
          kv('الحالة', statusText(cur.welcome)),
          kv('النص', cur.welcomeText),
          DIVIDER,
          `${p}ترحيب تشغيل | ${p}ترحيب ايقاف`,
          `${p}ترحيب نص أهلًا {name}`
        ], {
          buttons: [
            { id: 'cmd:antilink', text: 'منع الروابط' },
            { id: 'cmd:menu', text: 'القائمة' }
          ]
        });
      }
      const word = normalizeArabic(first);
      if (word === 'نص' || word === 'النص') {
        const newText = rest.slice(first.length).trim();
        if (!newText) return ctx.reply('اكتب النص بعد كلمة «نص»، واستخدم {name} للإشارة إلى العضو.');
        ctx.groups.update(ctx.jid, { welcomeText: newText.slice(0, 300) });
        return ctx.panel('✅ تحديث نص الترحيب', [newText.slice(0, 300)]);
      }
      const toggle = normalizeToggle(first);
      if (toggle === null) {
        return ctx.reply(`الأوامر: ${ctx.cfg.prefixes[0]}ترحيب تشغيل / ايقاف / نص <النص>`);
      }
      ctx.groups.update(ctx.jid, { welcome: toggle });
      return ctx.panel('👋 الترحيب', [`الترحيب: ${statusText(toggle)}`]);
    }
  },
  {
    id: 'antilink',
    name: 'منع_الروابط',
    aliases: ['مكافحة_الروابط', 'مكافحه_الروابط', 'منع الروابط', 'مكافحة الروابط', 'antilink'],
    category: 'admin',
    description: 'منع الأعضاء من إرسال الروابط',
    usage: '.منع_الروابط تشغيل | ايقاف | حذف | تحذير | طرد',
    ...adminGuard,
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const first = ctx.args[0];
      if (!first) {
        return ctx.panel('🚫 منع الروابط', [
          kv('الحالة', statusText(cur.antilink)),
          kv('الإجراء', actionLabel(cur.antilinkAction)),
          kv('حد التحذير', `${cur.warnsToKick} تحذيرات`)
        ], {
          buttons: [
            { id: 'cmd:antilink', text: 'تحديث' },
            { id: 'cmd:menu', text: 'القائمة' }
          ]
        });
      }
      const word = normalizeArabic(first);
      const actions = { حذف: 'delete', تحذير: 'warn', طرد: 'kick' };
      if (actions[word]) {
        ctx.groups.update(ctx.jid, { antilink: true, antilinkAction: actions[word] });
        return ctx.panel('🚫 منع الروابط', [`تم التفعيل بإجراء: ${actionLabel(actions[word])}`]);
      }
      const toggle = normalizeToggle(first);
      if (toggle === null) return ctx.reply('الصيغة: .منع_الروابط تشغيل | ايقاف | حذف | تحذير | طرد');
      ctx.groups.update(ctx.jid, { antilink: toggle });
      return ctx.panel('🚫 منع الروابط', [`الحالة: ${statusText(toggle)}`]);
    }
  },
  {
    id: 'revealDeleted',
    name: 'كشف_المحذوف',
    aliases: ['كشف_المحذوفات', 'كشف المحذوف', 'منع_الحذف', 'منع الحذف', 'منع_الحذف_رسائل', 'المحذوفات', 'anti_delete'],
    category: 'admin',
    description: 'إظهار الرسائل المحذوفة في المجموعة',
    usage: '.كشف_المحذوف تشغيل | ايقاف',
    ...adminGuard,
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const first = ctx.args[0];
      if (!first) return ctx.panel('🗑️ كشف المحذوف', [`الحالة: ${statusText(cur.revealDeleted)}`]);
      const toggle = normalizeToggle(first);
      if (toggle === null) return ctx.reply('الصيغة: .كشف_المحذوف تشغيل | ايقاف');
      ctx.groups.update(ctx.jid, { revealDeleted: toggle });
      return ctx.panel('🗑️ كشف المحذوف', [`الحالة: ${statusText(toggle)}`]);
    }
  },
  {
    id: 'lock',
    name: 'قفل',
    aliases: ['اقفال', 'إقفال'],
    category: 'admin',
    description: 'قفل المجموعة (المشرفون فقط يرسلون)',
    usage: '.قفل',
    ...adminGuard,
    async run(ctx) {
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      try {
        await ctx.sock.groupSettingUpdate(ctx.jid, 'announcement');
        return ctx.panel('🔒 قفل المجموعة', ['تم قفل المجموعة، المشرفون فقط يرسلون الآن']);
      } catch {
        return ctx.reply('تعذّر قفل المجموعة.');
      }
    }
  },
  {
    id: 'unlock',
    name: 'فتح',
    aliases: ['فتح_المجموعه', 'فتح_المجموعة'],
    category: 'admin',
    description: 'فتح المجموعة للجميع',
    usage: '.فتح',
    ...adminGuard,
    async run(ctx) {
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      try {
        await ctx.sock.groupSettingUpdate(ctx.jid, 'not_announcement');
        return ctx.panel('🔓 فتح المجموعة', ['تم فتح المجموعة للجميع']);
      } catch {
        return ctx.reply('تعذّر فتح المجموعة.');
      }
    }
  },
  {
    id: 'kick',
    name: 'طرد',
    aliases: ['اطرد', 'ازعج', 'kick'],
    category: 'admin',
    description: 'طرد عضو (رد على رسالته أو أشر عليه)',
    usage: '.طرد @عضو',
    ...adminGuard,
    async run(ctx) {
      const target = targetOf(ctx);
      if (!target) return ctx.reply(`حدد مين تبغى تطرده: رد على رسالته أو اكتب ${ctx.cfg.prefixes[0]}طرد @عضو`);
      if (sameUser(target, ctx.sender)) return ctx.reply('ما تقدر تطرد نفسك.');
      if (ctx.metadata && isGroupAdmin(ctx.metadata, target)) {
        return ctx.reply('ما أقدر أطرد مشرفًا.');
      }
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      try {
        await ctx.sock.groupParticipantsUpdate(ctx.jid, [target], 'remove');
        return ctx.panel('👟 طرد', [`تم طرد ${mention(target)}.`]);
      } catch {
        return ctx.reply('تعذّر طرد العضو.');
      }
    }
  },
  {
    id: 'promote',
    name: 'ترقيه',
    aliases: ['ترقية', 'ترقيه_مشرف', 'promote'],
    category: 'admin',
    description: 'ترقية عضو إلى مشرف',
    usage: '.ترقيه @عضو',
    ...adminGuard,
    async run(ctx) {
      const target = targetOf(ctx);
      if (!target) return ctx.reply('حدد العضو: .ترقيه @عضو');
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      if (ctx.metadata && isGroupAdmin(ctx.metadata, target)) return ctx.reply('هذا العضو مشرف أصلًا.');
      try {
        await ctx.sock.groupParticipantsUpdate(ctx.jid, [target], 'promote');
        return ctx.panel('⭐ ترقية', [`تمت ترقية ${mention(target)} إلى مشرف.`]);
      } catch {
        return ctx.reply('تعذّرت الترقية.');
      }
    }
  },
  {
    id: 'demote',
    name: 'تنزيل',
    aliases: ['تنزيل_مشرف', 'demote'],
    category: 'admin',
    description: 'تنزيل مشرف إلى عضو عادي',
    usage: '.تنزيل @عضو',
    ...adminGuard,
    async run(ctx) {
      const target = targetOf(ctx);
      if (!target) return ctx.reply('حدد المشرف: .تنزيل @عضو');
      if (sameUser(target, ctx.sender)) return ctx.reply('ما تقدر تنزّل نفسك.');
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      try {
        await ctx.sock.groupParticipantsUpdate(ctx.jid, [target], 'demote');
        return ctx.panel('⬇️ تنزيل', [`تم تنزيل ${mention(target)} إلى عضو عادي.`]);
      } catch {
        return ctx.reply('تعذّر التنزيل.');
      }
    }
  },
  {
    id: 'addMember',
    name: 'اضافه',
    aliases: ['إضافة', 'اضف', 'add'],
    category: 'admin',
    description: 'إضافة عضو برقمه إلى المجموعة',
    usage: '.اضافه 9677xxxxxxxx',
    ...adminGuard,
    async run(ctx) {
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      const raw = (ctx.rest || '').trim().replace(/^@/, '');
      const phone = normalizePhone(raw) || normalizePhone(ctx.args[0]);
      if (!phone) return ctx.reply('اكتب رقم العضو بالصيغة الدولية: .اضافه 9677xxxxxxxx');
      try {
        const res = await ctx.sock.groupParticipantsUpdate(ctx.jid, [`${phone}@s.whatsapp.net`], 'add');
        return ctx.panel('➕ إضافة عضو', [`تمت محاولة إضافة +${phone}.`, res?.[0]?.status ? `الحالة: ${res[0].status}` : '']);
      } catch {
        return ctx.reply('تعذّرت الإضافة (قد تكون الخصوصية تمنع).');
      }
    }
  },
  {
    id: 'groupLink',
    name: 'الرابط',
    aliases: ['رابط_المجموعه', 'رابط_المجموعة', 'link'],
    category: 'admin',
    description: 'جلب رابط دعوة المجموعة',
    usage: '.الرابط',
    ...adminGuard,
    async run(ctx) {
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      try {
        const code = await ctx.sock.groupInviteCode(ctx.jid);
        return ctx.panel('🔗 رابط المجموعة', [`https://chat.whatsapp.com/${code}`]);
      } catch {
        return ctx.reply('تعذّر جلب الرابط.');
      }
    }
  },
  {
    id: 'groupInfo',
    name: 'معلومات_المجموعه',
    aliases: ['معلومات_المجموعة', 'معلومات المجموعة', 'groupinfo', 'infogroup'],
    category: 'admin',
    description: 'معلومات المجموعة: الاسم، الوصف، المالك، المشرفون، الأعضاء',
    usage: '.معلومات_المجموعه',
    ...adminGuard,
    async run(ctx) {
      const m = ctx.metadata || {};
      const members = participantMentions(m);
      const adminMentions = members.filter((p) => p.admin);
      const ownerEntry = members.find(
        (p) => sameUser(p.jid, m.owner || '') || (m.ownerPn && sameUser(p.jid, m.ownerPn))
      );
      const lines = [
        kv('الاسم', m.subject || 'بدون اسم'),
        kv('الوصف', String(m.desc || 'لا يوجد').slice(0, 200)),
        kv('الأعضاء', `${members.length}`),
        kv('المشرفون', `${adminMentions.length}`),
        ownerEntry ? kv('المالك', `@${ownerEntry.user}`) : null,
        adminMentions.length ? `المشرفون: ${adminMentions.map((a) => `@${a.user}`).join(' ')}` : null
      ].filter(Boolean);
      return ctx.reply(frame('📊 معلومات المجموعة', lines), {
        mentions: [ownerEntry?.jid, ...adminMentions.map((a) => a.jid)].filter(Boolean)
      });
    }
  },
  {
    id: 'tagAll',
    name: 'تاك_الكل',
    aliases: ['منشن_الكل', 'الكل', 'منشن', 'تاك_للكل', 'tagall'],
    category: 'admin',
    description: 'منشن كل أعضاء المجموعة مع رسالة',
    usage: '.تاك_الكل اجتماع الليلة 8',
    ...adminGuard,
    async run(ctx) {
      const members = participantMentions(ctx.metadata);
      if (!members.length) return ctx.reply('ما لقيت أعضاء المجموعة.');
      const note = (ctx.rest || '📣 تنبيه للجميع').trim();
      const chunks = chunkMentions(members, 40);
      for (let i = 0; i < chunks.length; i += 1) {
        const part = chunks[i];
        const ids = part.map((m) => m.jid);
        const lines = [
          i === 0 ? note : `${note} (${i + 1}/${chunks.length})`,
          DIVIDER,
          part.map((m) => `@${m.user}`).join(' ')
        ];
        const body = frame('📣 تنبيه', lines);
        if (i === 0) await ctx.reply(body, { mentions: ids });
        else await ctx.outbound.sendText(ctx.jid, body, { quoted: ctx.msg, mentions: ids });
      }
      return null;
    }
  },
  {
    id: 'hideTag',
    name: 'همسه',
    aliases: ['منشن_مخفي', 'مخفي', 'اخفاء', 'hidetag'],
    category: 'admin',
    description: 'إرسال رسالة مع منشن مخفي لكل الأعضاء',
    usage: '.همسه تنبيه خفي',
    ...adminGuard,
    async run(ctx) {
      const ids = participantIds(ctx);
      if (!ids.length) return ctx.reply('ما لقيت أعضاء المجموعة.');
      const note = (ctx.rest || '👀').trim();
      // منشن مخفي: النص عادي بلا @ ظاهرة، والإشارات في mentions فتُنبَّه الأجهزة
      return ctx.reply(note, { mentions: ids });
    }
  },
  {
    id: 'warn',
    name: 'تحذير',
    aliases: ['انذار', 'إنذار', 'warn'],
    category: 'admin',
    description: 'إعطاء تحذير لعضو',
    usage: '.تحذير @عضو السبب',
    ...adminGuard,
    async run(ctx) {
      const target = targetOf(ctx);
      if (!target) return ctx.reply('حدد العضو: رد على رسالته أو اكتب .تحذير @عضو');
      const warns = ctx.economy.addWarn(ctx.jid, target);
      const max = ctx.groups.get(ctx.jid).warnsToKick || 3;
      return ctx.panel('⚠️ تحذير', [`${mention(target)} وصل إلى ${formatNumber(warns)}/${max} تحذيرات.`], {
        mentions: [target]
      });
    }
  },
  {
    id: 'warns',
    name: 'التحذيرات',
    aliases: ['تحذيراتي', 'warns'],
    category: 'admin',
    description: 'عرض تحذيرات عضو',
    usage: '.التحذيرات @عضو',
    ...adminGuard,
    async run(ctx) {
      const target = targetOf(ctx) || ctx.sender;
      const u = ctx.economy.getUser(ctx.jid, target);
      return ctx.panel('📋 التحذيرات', [`${mention(target)} عنده ${formatNumber(u.warns || 0)} تحذير.`], {
        mentions: [target]
      });
    }
  },
  {
    id: 'resetwarns',
    name: 'تصفير_التحذيرات',
    aliases: ['مسح_التحذيرات'],
    category: 'admin',
    description: 'تصفير تحذيرات عضو',
    usage: '.تصفير_التحذيرات @عضو',
    ...adminGuard,
    async run(ctx) {
      const target = targetOf(ctx);
      if (!target) return ctx.reply('حدد العضو.');
      ctx.economy.resetWarns(ctx.jid, target);
      return ctx.panel('✅ تصفير التحذيرات', [`تم تصفير تحذيرات ${mention(target)}.`], {
        mentions: [target]
      });
    }
  }
];

/** وصف إجراء منع الروابط بالعربية */
export function actionLabel(action) {
  if (action === 'warn') return 'حذف + تحذير';
  if (action === 'kick') return 'حذف + تحذير ثم طرد عند تجاوز الحد';
  return 'حذف فقط';
}

export { formatNumber, frame };
