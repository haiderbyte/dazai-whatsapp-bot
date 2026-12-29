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
import { isGroupAdmin, sameUser, botIdentifiers, getBotIdentity } from '../lib/permissions.js';
import { normalizeToggle } from './ai.js';
import { normalizePhone } from '../lib/tools.js';
import { createMemberDirectory } from '../lib/members.js';
import { loadMenuImage } from '../lib/menu-image.js';
import { openQuotedWithBaileys } from './images.js';
import { downloadMediaMessage } from '../lib/baileys.js';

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
    quotedParticipant: ctx.quotedSender || ctx.quotedParticipant,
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
    const phoneJid = /@s\.whatsapp\.net$/i.test(jid) ? jid : p.phoneNumber ? String(p.phoneNumber) : null;
    const name = String(p.notify || p.name || p.pushName || '').slice(0, 60);
    out.push({
      jid,
      user: jidUser(jid),
      id: p.id ? String(p.id) : null,
      lid: p.lid ? String(p.lid) : (/@lid$/i.test(jid) ? jid : null),
      phone: phoneJid,
      name,
      // نص الإشارة: @رقم عند توفر phoneNumber، وإلا الاسم العادي بدل رقم LID خام
      mention: phoneJid ? `@${jidUser(phoneJid)}` : name || 'عضو',
      admin: p.admin || (p.isAdmin ? 'admin' : null) || (p.isSuperAdmin ? 'superadmin' : null)
    });
  }
  return out;
}

/** كل معرّفات أعضاء المجموعة من بيانات المجموعة */
function participantIds(ctx) {
  return participantMentions(ctx.metadata).map((m) => m.jid);
}

/** هل الهدف هو البوت نفسه؟ (نمنع طرده/إخراجه من المجموعة) */
function isBotTarget(ctx, target) {
  if (!target) return false;
  const ids = [
    ...botIdentifiers(ctx?.sock?.user || {}),
    ...getBotIdentity(),
    ctx?.botJid || ''
  ].filter(Boolean);
  return ids.some((id) => sameUser(id, target));
}

/** دليل الأعضاء الموحّد من ctx أو من بيانات المجموعة */
function membersOf(ctx) {
  if (ctx?.members?.all) return ctx.members;
  return createMemberDirectory({ metadata: ctx?.metadata });
}

/** إشارة عضو: ترجع { text, jids } */
function mentionFor(ctx, jid) {
  if (ctx?.memberMention) return ctx.memberMention(jid);
  return membersOf(ctx).mentionOf(jid);
}

/** يرسل رسالة مع صورة المجموعة (أو صورة القائمة الافتراضية عند غيابها) */
async function sendWithGroupImage(ctx, text, mentions = []) {
  const body = String(text || '');
  const opts = { quoted: ctx.msg, mentions };
  const url = typeof ctx.groupPictureUrl === 'function' ? await ctx.groupPictureUrl() : '';
  if (url && typeof ctx.outbound?.send === 'function') {
    try {
      await ctx.outbound.send(ctx.jid, { image: { url }, caption: body.slice(0, 1000) }, opts);
      return null;
    } catch {
      // نجرب الصورة الافتراضية
    }
  }
  const image = ctx.cfg ? loadMenuImage(ctx.cfg) : null;
  if (image?.buffer && typeof ctx.outbound?.sendImage === 'function') {
    try {
      await ctx.outbound.sendImage(ctx.jid, image.buffer, body.slice(0, 1000), image.mimetype || 'image/jpeg', opts);
      return null;
    } catch {
      // نجرب النص
    }
  }
  return ctx.reply(body, { mentions });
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
    description: 'ترحيب الأعضاء الجدد وتعديل نص الترحيب',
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
            { id: 'cmd:antilink', text: '📋 منع الروابط' },
            { id: 'cmd:menu', text: '📋 القائمة' }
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
    name: 'منع',
    aliases: ['منع_الروابط', 'مكافحة_الروابط', 'مكافحه_الروابط', 'منع الروابط', 'مكافحة الروابط', 'antilink'],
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
            { id: 'cmd:antilink', text: '📋 تحديث' },
            { id: 'cmd:menu', text: '📋 القائمة' }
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
    name: 'محذوف',
    aliases: ['كشف_المحذوف', 'كشف_المحذوفات', 'كشف المحذوف', 'منع_الحذف', 'منع الحذف', 'منع_الحذف_رسائل', 'المحذوفات', 'anti_delete'],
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
    description: 'طرد عضو (بالرد أو الإشارة)',
    usage: '.طرد @عضو',
    ...adminGuard,
    async run(ctx) {
      const target = targetOf(ctx);
      if (!target) return ctx.reply(`حدد مين تبغى تطرده: رد على رسالته أو اكتب ${ctx.cfg.prefixes[0]}طرد @عضو`);
      if (sameUser(target, ctx.sender)) return ctx.reply('ما تقدر تطرد نفسك.');
      if (isBotTarget(ctx, target)) return ctx.reply('ما أقدر أطرد نفسي؛ البوت محمي من الإخراج من المجموعة.');
      if (ctx.metadata && isGroupAdmin(ctx.metadata, target)) {
        return ctx.reply('ما أقدر أطرد مشرفًا.');
      }
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      try {
        const targetJid = ctx.memberKey ? ctx.memberKey(target) || target : target;
        await ctx.sock.groupParticipantsUpdate(ctx.jid, [targetJid], 'remove');
        const mm = mentionFor(ctx, target);
        return ctx.panel('👟 طرد', [`تم طرد ${mm.text}.`], { mentions: mm.jids });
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
      if (isBotTarget(ctx, target)) return ctx.reply('البوت محمي وما يحتاج ترقية.');
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      if (ctx.metadata && isGroupAdmin(ctx.metadata, target)) return ctx.reply('هذا العضو مشرف أصلًا.');
      try {
        const targetJid = ctx.memberKey ? ctx.memberKey(target) || target : target;
        await ctx.sock.groupParticipantsUpdate(ctx.jid, [targetJid], 'promote');
        const mm = mentionFor(ctx, target);
        return ctx.panel('⭐ ترقية', [`تمت ترقية ${mm.text} إلى مشرف.`], { mentions: mm.jids });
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
      if (isBotTarget(ctx, target)) return ctx.reply('البوت محمي — لا يمكن تنزيله من الإشراف.');
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      try {
        const targetJid = ctx.memberKey ? ctx.memberKey(target) || target : target;
        await ctx.sock.groupParticipantsUpdate(ctx.jid, [targetJid], 'demote');
        const mm = mentionFor(ctx, target);
        return ctx.panel('⬇️ تنزيل', [`تم تنزيل ${mm.text} إلى عضو عادي.`], { mentions: mm.jids });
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
    description: 'إضافة عضو برقمه',
    usage: '.اضافه 9677xxxxxxxx',
    ...adminGuard,
    async run(ctx) {
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      const raw = (ctx.rest || '').trim().replace(/^@/, '');
      const phone = normalizePhone(raw) || normalizePhone(ctx.args[0]);
      if (!phone) return ctx.reply('اكتب رقم العضو بالصيغة الدولية: .اضافه 9677xxxxxxxx');
      if (isBotTarget(ctx, phone)) return ctx.reply('هذا رقم البوت نفسه.');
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
    name: 'رابط',
    aliases: ['الرابط', 'رابط_المجموعه', 'رابط_المجموعة', 'link'],
    category: 'admin',
    description: 'رابط دعوة المجموعة',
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
    name: 'مجموعه',
    aliases: ['معلومات_المجموعه', 'معلومات_المجموعة', 'معلومات المجموعة', 'groupinfo', 'infogroup'],
    category: 'admin',
    description: 'اسم المجموعة ووصفها والمالك والمشرفون والأعضاء',
    usage: '.معلومات_المجموعه',
    ...adminGuard,
    async run(ctx) {
      const m = ctx.metadata || {};
      const members = membersOf(ctx);
      const allMembers = members.all();
      const adminRecords = allMembers.filter((p) => p.isAdmin);
      const ownerEntry =
        allMembers.find((p) => p.admin === 'superadmin') ||
        allMembers.find(
          (p) => sameUser(p.phone || p.key, m.owner || '') || (m.ownerPn && sameUser(p.phone || p.key, m.ownerPn))
        ) ||
        (m.owner ? members.resolve(m.owner) : null);
      const mmOwner = ownerEntry ? members.mentionOf(ownerEntry.key || ownerEntry.jid) : null;
      const adminMentions = [];
      const adminTexts = [];
      for (const a of adminRecords) {
        const mm = members.mentionOf(a.key || a.jid);
        adminTexts.push(mm.text);
        for (const j of mm.jids) adminMentions.push(j);
      }
      const lines = [
        kv('الاسم', m.subject || 'بدون اسم'),
        kv('الوصف', String(m.desc || 'لا يوجد').slice(0, 200)),
        kv('الأعضاء', `${allMembers.length}`),
        kv('المشرفون', `${adminRecords.length}`),
        mmOwner ? kv('المالك', mmOwner.text) : null,
        adminTexts.length ? `المشرفون: ${adminTexts.join(' ')}` : null
      ].filter(Boolean);
      const mentions = [...new Set([...(mmOwner?.jids || []), ...adminMentions])];
      return sendWithGroupImage(ctx, frame('📊 معلومات المجموعة', lines), mentions);
    }
  },
  {
    id: 'tagAll',
    name: 'منشن',
    aliases: ['تاك_الكل', 'منشن_الكل', 'الكل', 'منشن', 'تاك_للكل', 'tagall'],
    category: 'admin',
    description: 'منشن كل الأعضاء برسالة',
    usage: '.تاك_الكل اجتماع الليلة 8',
    ...adminGuard,
    async run(ctx) {
      // الكود الجديد للمالك: نفس المعرّف في mentions والنص (@p.id.split('@')[0])
      const participants = (ctx.metadata?.participants || [])
        .map((p) => (typeof p === 'string' ? p : p?.id))
        .filter(Boolean)
        .map(String);
      if (!participants.length) return ctx.reply('ما لقيت أعضاء المجموعة.');
      const note = (ctx.rest || '📣 نداء للجميع').trim();
      const size = 40;
      const total = Math.ceil(participants.length / size);
      for (let i = 0; i < participants.length; i += size) {
        const page = Math.floor(i / size) + 1;
        const ids = participants.slice(i, i + size);
        const header = total > 1 ? `📢 نداء للجميع (${page}/${total})` : '📢 نداء للجميع';
        const lines = [
          `╭━━━〔 ${header} 〕━━━╮`,
          note ? `┃ ${note}` : null,
          '┃',
          ...ids.map((id) => `┃ @${id.split('@')[0]}`),
          '╰━━━━━━━━━━━━━━━━━━╯'
        ].filter(Boolean);
        const body = lines.join('\n');
        if (page === 1) await ctx.reply(body, { mentions: ids });
        else await ctx.outbound.sendText(ctx.jid, body, { quoted: ctx.msg, mentions: ids });
      }
      return null;
    }
  },
  {
    id: 'hideTag',
    name: 'مخفي',
    aliases: ['همسه', 'منشن_مخفي', 'مخفي', 'اخفاء', 'hidetag'],
    category: 'admin',
    description: 'رسالة بمنشن مخفي لكل الأعضاء',
    usage: '.همسه تنبيه خفي',
    ...adminGuard,
    async run(ctx) {
      // الكود الجديد للمالك: mentions = participants.map(p => p.id)، ومع الرد على صورة/فيديو
      // ينزّل الوسائط ويكتب الكابشن (أو المخفي) مع mentions
      const participants = (ctx.metadata?.participants || [])
        .map((p) => (typeof p === 'string' ? p : p?.id))
        .filter(Boolean)
        .map(String);
      if (!participants.length) return ctx.reply('ما لقيت أعضاء المجموعة.');
      const hiddenText = (ctx.rest || '').trim();
      const quotedSource = ctx.quotedRaw || ctx.quoted || null;

      if (quotedSource) {
        try {
          const opened = await openQuotedWithBaileys({
            quotedRaw: quotedSource,
            jid: ctx.jid,
            stanzaId: ctx.quotedId,
            participant: ctx.quotedParticipant,
            updateMedia:
              typeof ctx.sock?.updateMediaMessage === 'function'
                ? ctx.sock.updateMediaMessage.bind(ctx.sock)
                : null,
            downloadMedia:
              typeof ctx.runtime?.viewOnceVault?.downloadMedia === 'function'
                ? ctx.runtime.viewOnceVault.downloadMedia
                : downloadMediaMessage,
            logger: ctx.logger
          });
          if (opened?.buffer && (opened.kind === 'image' || opened.kind === 'video')) {
            const caption = hiddenText || opened.caption || '📢 نداء لجميع أعضاء المجموعة';
            const mediaKey = opened.kind === 'image' ? 'image' : 'video';
            const mimetype = opened.mimetype || (opened.kind === 'image' ? 'image/jpeg' : 'video/mp4');
            await ctx.outbound.send(
              ctx.jid,
              { [mediaKey]: opened.buffer, caption, mimetype },
              { quoted: ctx.msg, mentions: participants }
            );
            return null;
          }
        } catch (err) {
          ctx.logger?.debug?.({ err: err?.message }, 'تعذّر تنزيل وسائط الاقتباس للمخفي');
        }
      }

      const quotedText =
        typeof ctx.quoted === 'object' && ctx.quoted
          ? ctx.quoted.conversation ||
            ctx.quoted.extendedTextMessage?.text ||
            ctx.quoted.imageMessage?.caption ||
            ctx.quoted.videoMessage?.caption ||
            ''
          : '';
      const note = hiddenText || String(quotedText || '').trim() || '📢 نداء لجميع أعضاء المجموعة';
      // منشن مخفي: النص عادي بلا @ ظاهرة، والإشارات في mentions فتُنبَّه الأجهزة
      return ctx.reply(note, { mentions: participants });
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
      const targetKey = ctx.memberKey ? ctx.memberKey(target) || target : target;
      const warns = ctx.economy.addWarn(ctx.jid, targetKey);
      const max = ctx.groups.get(ctx.jid).warnsToKick || 3;
      const mm = mentionFor(ctx, target);
      return ctx.panel('⚠️ تحذير', [`${mm.text} وصل إلى ${formatNumber(warns)}/${max} تحذيرات.`], {
        mentions: mm.jids
      });
    }
  },
  {
    id: 'warns',
    name: 'تحذيرات',
    aliases: ['التحذيرات', 'تحذيراتي', 'warns'],
    category: 'admin',
    description: 'عرض تحذيرات عضو',
    usage: '.التحذيرات @عضو',
    ...adminGuard,
    async run(ctx) {
      const target = targetOf(ctx) || ctx.sender;
      const targetKey = ctx.memberKey ? ctx.memberKey(target) || target : target;
      const u = ctx.economy.getUser(ctx.jid, targetKey);
      const mm = mentionFor(ctx, target);
      return ctx.panel('📋 التحذيرات', [`${mm.text} عنده ${formatNumber(u.warns || 0)} تحذير.`], {
        mentions: mm.jids
      });
    }
  },
  {
    id: 'resetwarns',
    name: 'صفر',
    aliases: ['تصفير_التحذيرات', 'مسح_التحذيرات'],
    category: 'admin',
    description: 'تصفير تحذيرات عضو',
    usage: '.تصفير_التحذيرات @عضو',
    ...adminGuard,
    async run(ctx) {
      const target = targetOf(ctx);
      if (!target) return ctx.reply('حدد العضو.');
      const targetKey = ctx.memberKey ? ctx.memberKey(target) || target : target;
      ctx.economy.resetWarns(ctx.jid, targetKey);
      const mm = mentionFor(ctx, target);
      return ctx.panel('✅ تصفير التحذيرات', [`تم تصفير تحذيرات ${mm.text}.`], {
        mentions: mm.jids
      });
    }
  },
  {
    id: 'deleteMsg',
    name: 'حذف',
    aliases: ['حذف_الرسالة', 'حذف_رسالة', 'احذف', 'امسح_الرسالة', 'delete', 'del'],
    category: 'admin',
    description: 'حذف الرسالة المردود عليها للجميع',
    usage: '.حذف (رد على الرسالة)',
    ...adminGuard,
    async run(ctx) {
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      if (!ctx.quotedId) return ctx.reply('رد على الرسالة اللي تبي أحذفها.');
      const botIds = [...botIdentifiers(ctx?.sock?.user || {}), ...getBotIdentity()];
      const fromMe =
        Boolean(ctx.quotedFromMe) || botIds.some((id) => sameUser(id, ctx.quotedParticipant));
      const key = {
        remoteJid: ctx.jid,
        fromMe,
        id: ctx.quotedId
      };
      if (ctx.quotedParticipant) key.participant = ctx.quotedParticipant;
      try {
        await ctx.sock.sendMessage(ctx.jid, { delete: key });
        return ctx.panel('🗑️ حذف رسالة', ['تم حذف الرسالة للجميع.']);
      } catch {
        return ctx.reply('تعذّر حذف الرسالة.');
      }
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
