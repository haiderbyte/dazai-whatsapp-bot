/**
 * ملف: src/plugins/extra-admin.js
 * الوظيفة: أوامر إدارة مجموعات إضافية — 1.12.0:
 *   - .قواعد (عرض/ضبط قواعد المجموعة)
 *   - .تحقق (كابتشا عند دخول عضو جديد)
 *   - .مضاد + .فك_الغزو (مضاد الغزو)
 *   - .بطيء (الوضع البطيء بالأعضاء)
 *   - .امسح (حذف آخر رسائل المجموعة)
 *   - .كبير (منع الكتابة بحروف كبيرة)
 *   - .توجيه (منع الرسائل المعاد توجيهها)
 *   - .رد (ردود تلقائية بكلمات مفتاحية)
 *   - .ملاحظه (ملاحظات المجموعة)
 *   - .بلاغ (إبلاغ المشرفين عن رسالة)
 *   - .ملخص_يومي (ملخص يومي للمجموعة)
 *   - .تصويت (استفتاء واتساب الأصلي في المجموعة)
 * الحالة لكل مجموعة في مخزن إعدادات المجموعات (groups.json) عبر ctx.groups.
 */

import { frame, errFrame, DIVIDER, kv } from '../lib/frames.js';
import { normalizeArabic, normalizeDigits, truncate, jidUser } from '../lib/text.js';
import { extractMessageText } from '../lib/safety.js';
import { normalizeToggle } from './ai.js';
import { participantMentions } from './admin.js';
import { randomInt } from '../lib/tools.js';

const statusText = (on) => (on ? '✅ مفعّل' : '❌ متوقف');
const adminGuard = { groupOnly: true, adminOnly: true };

/** سؤال كابتشا حسابي بسيط: { a, b, answer, text } */
export function buildCaptchaQuestion(rng = Math.random) {
  const a = randomInt(2, 9, rng);
  const b = randomInt(2, 9, rng);
  return { a, b, answer: a + b, text: `${a} + ${b}` };
}

/** هل الرسالة إجابة صحيحة على سؤال الكابتشا؟ */
export function isCaptchaAnswer(text, answer) {
  const digits = normalizeDigits(String(text || '')).replace(/[^\d]/g, '');
  if (!digits) return false;
  return Number(digits) === Number(answer);
}

/** يقرأ عددًا صحيحًا من وسيط */
function readInt(token, fallback = null) {
  const digits = normalizeDigits(String(token || '')).replace(/[^\d-]/g, '');
  if (!digits) return fallback;
  const n = Number(digits);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

/** نص ملخص يومي للمجموعة من عداداتها */
export function formatDailyDigest({ dateKey, total = 0, top = [] } = {}) {
  const lines = [
    kv('التاريخ', dateKey || 'اليوم'),
    kv('عدد الرسائل', String(total)),
    top.length ? '🏆 الأكثر تفاعلًا:' : 'ما أحد أرسل رسائل اليوم.',
    ...top.map((t, i) => `${i + 1}. ${t.name}: ${t.count}`)
  ];
  return frame('📊 الملخص اليومي', lines);
}

export const extraAdminCommands = [
  {
    id: 'rules',
    name: 'قواعد',
    aliases: ['القوانين', 'قوانين', 'قواعد_المجموعه', 'قواعد_المجموعة', 'rules'],
    category: 'admin',
    groupOnly: true,
    description: 'قواعد المجموعة: عرض القواعد أو ضبطها (للمشرفين/المالك)',
    usage: '.قواعد | .قواعد <النص> | .قواعد مسح',
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const rest = String(ctx.rest || '').trim();
      if (!rest) {
        return ctx.panel('📜 قواعد المجموعة', [
          cur.rules ? String(cur.rules) : 'ما فيه قواعد محفوظة لهذه المجموعة.'
        ], {
          buttons: [{ id: 'cmd:rules', text: '📋 تحديث' }, { id: 'cmd:menu', text: '📋 الأوامر' }]
        });
      }
      if (!ctx.isAdmin && !ctx.isOwner) {
        return ctx.reply(errFrame('تعديل القواعد للمشرفين فقط؛ اكتب .قواعد لعرضها.', 'قواعد'));
      }
      if (['مسح', 'حذف', 'الغاء', 'إلغاء', 'clear'].includes(normalizeArabic(rest))) {
        ctx.groups.update(ctx.jid, { rules: '' });
        return ctx.panel('📜 قواعد المجموعة', ['✅ تم مسح القواعد.']);
      }
      const text = rest.slice(0, 1000);
      ctx.groups.update(ctx.jid, { rules: text });
      return ctx.panel('📜 قواعد المجموعة', ['✅ تم حفظ القواعد.', DIVIDER, text]);
    }
  },
  {
    id: 'captcha',
    name: 'تحقق',
    aliases: ['التحقق', 'كابتشا', 'captcha'],
    category: 'admin',
    description: 'كابتشا عند دخول عضو جديد: يسأله سؤالًا ويطرده إن لم يجب',
    usage: '.تحقق تشغيل | .تحقق ايقاف',
    ...adminGuard,
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const first = ctx.args?.[0];
      if (!first) return ctx.panel('🔐 التحقق', [kv('الحالة', statusText(cur.captcha))]);
      const toggle = normalizeToggle(first);
      if (toggle === null) return ctx.reply('الصيغة: .تحقق تشغيل | ايقاف');
      if (toggle && !ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      ctx.groups.update(ctx.jid, { captcha: toggle });
      return ctx.panel('🔐 التحقق', [
        kv('الحالة', statusText(toggle)),
        'الأعضاء الجدد يُسألون سؤالًا حسابيًا بسيطًا خلال 60 ثانية.'
      ]);
    }
  },
  {
    id: 'antiRaid',
    name: 'مضاد',
    aliases: ['مضاد_الغزو', 'منع_الغزو', 'anti_raid', 'antiraid'],
    category: 'admin',
    description: 'مضاد الغزو: يقفل المجموعة ويطرد الداخلين لو دخل مجموعة دفعة واحدة',
    usage: '.مضاد تشغيل | .مضاد ايقاف',
    ...adminGuard,
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const first = ctx.args?.[0];
      if (!first) return ctx.panel('🚨 مضاد الغزو', [kv('الحالة', statusText(cur.antiRaid))]);
      const toggle = normalizeToggle(first);
      if (toggle === null) return ctx.reply('الصيغة: .مضاد تشغيل | ايقاف');
      ctx.groups.update(ctx.jid, { antiRaid: toggle });
      return ctx.panel('🚨 مضاد الغزو', [
        kv('الحالة', statusText(toggle)),
        'عند دخول 5 أعضاء خلال 10 ثوانٍ يُقفل البوت المجموعة مؤقتًا ويطرد الداخلين.'
      ]);
    }
  },
  {
    id: 'raidLift',
    name: 'فك_الغزو',
    aliases: ['فك الغزو', 'فك_غزو', 'الغاء_الغزو', 'فك_المضاد', 'raidlift'],
    category: 'admin',
    description: 'يفك قفل الغزو ويعيد فتح المجموعة',
    usage: '.فك_الغزو',
    ...adminGuard,
    async run(ctx) {
      const state = ctx.runtime?.raidState;
      const entry = state instanceof Map ? state.get(ctx.jid) : null;
      if (state instanceof Map) state.delete(ctx.jid);
      let reopened = false;
      if (ctx.botIsAdmin) {
        try {
          await ctx.sock.groupSettingUpdate(ctx.jid, 'not_announcement');
          reopened = true;
        } catch {
          // إعادة الفتح تحسينية
        }
      }
      return ctx.panel('🛡️ فك الغزو', [
        entry ? '✅ تم إلغاء قفل الغزو.' : 'ما فيه قفل غزو نشط حاليًا.',
        reopened ? 'تم فتح المجموعة للجميع.' : null,
        !reopened && ctx.botIsAdmin ? 'تعذّر إعادة فتح المجموعة تلقائيًا.' : null,
        !ctx.botIsAdmin ? 'لازم أكون مشرفًا في المجموعة أولًا.' : null
      ].filter(Boolean));
    }
  },
  {
    id: 'slowmode',
    name: 'بطيء',
    aliases: ['بطء', 'الوضع_البطيء', 'slowmode'],
    category: 'admin',
    description: 'الوضع البطيء: يحذف رسائل الأعضاء المتكررة بسرعة (بالثواني)',
    usage: '.بطيء 10 | .بطيء ايقاف | .بطيء',
    ...adminGuard,
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const first = ctx.args?.[0];
      if (!first) {
        return ctx.panel('🐢 الوضع البطيء', [
          kv('الحالة', Number(cur.slowmode) > 0 ? `مفعّل (${cur.slowmode} ثانية)` : '❌ متوقف')
        ]);
      }
      const toggle = normalizeToggle(first);
      let seconds = 0;
      if (toggle === false) seconds = 0;
      else if (first && normalizeArabic(first) !== 'ايقاف') {
        const n = readInt(first);
        if (n === null || n < 0) return ctx.reply('اكتب مدة بالثواني بين 1 و 3600: .بطيء 10');
        seconds = Math.min(3600, Math.max(1, n));
      } else {
        return ctx.reply('الصيغة: .بطيء <ثواني> | .بطيء ايقاف');
      }
      if (seconds > 0 && !ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      ctx.groups.update(ctx.jid, { slowmode: seconds });
      return ctx.panel('🐢 الوضع البطيء', [
        kv('الحالة', seconds > 0 ? `مفعّل (${seconds} ثانية)` : '❌ متوقف')
      ]);
    }
  },
  {
    id: 'purge',
    name: 'امسح',
    aliases: ['مسح_الرسائل', 'تنظيف_الرسائل', 'purge', 'clear'],
    category: 'admin',
    description: 'حذف آخر رسائل المجموعة (للجميع)',
    usage: '.امسح 10',
    ...adminGuard,
    async run(ctx) {
      if (!ctx.botIsAdmin) return ctx.reply('لازم أكون مشرفًا في المجموعة أولًا.');
      const n = Math.min(50, Math.max(1, readInt(ctx.args?.[0], 10) || 10));
      const map = ctx.runtime?.recentMessages;
      const list = map instanceof Map ? map.get(ctx.jid) || [] : [];
      const keys = list.filter((k) => k && k.id && k.id !== ctx.key?.id).slice(-n).reverse();
      if (!keys.length) return ctx.reply('ما عندي رسائل قريبة في الذاكرة أحذفها.');
      let deleted = 0;
      for (const key of keys) {
        try {
          if (typeof ctx.outbound?.deleteMessage === 'function') {
            await ctx.outbound.deleteMessage(ctx.jid, key);
          } else {
            await ctx.sock.sendMessage(ctx.jid, { delete: key });
          }
          deleted += 1;
        } catch {
          // نكمل الباقي
        }
        if (deleted < keys.length) await new Promise((r) => setTimeout(r, 120));
      }
      return ctx.panel('🧹 مسح رسائل', [kv('المحذوف', `${deleted} من ${keys.length}`)]);
    }
  },
  {
    id: 'antiCaps',
    name: 'كبير',
    aliases: ['منع_الكابس', 'كابس', 'anti_caps', 'anticaps'],
    category: 'admin',
    description: 'منع الكتابة بحروف إنجليزية كبيرة (يكبس) في المجموعة',
    usage: '.كبير تشغيل | .كبير ايقاف',
    ...adminGuard,
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const first = ctx.args?.[0];
      if (!first) return ctx.panel('🔠 منع الكابس', [kv('الحالة', statusText(cur.antiCaps))]);
      const toggle = normalizeToggle(first);
      if (toggle === null) return ctx.reply('الصيغة: .كبير تشغيل | ايقاف');
      ctx.groups.update(ctx.jid, { antiCaps: toggle });
      return ctx.panel('🔠 منع الكابس', [kv('الحالة', statusText(toggle))]);
    }
  },
  {
    id: 'antiForward',
    name: 'توجيه',
    aliases: ['منع_التوجيه', 'منع_التحويل', 'anti_forward', 'antiforward'],
    category: 'admin',
    description: 'منع الرسائل المعاد توجيهها (forward) للأعضاء',
    usage: '.توجيه تشغيل | .توجيه ايقاف',
    ...adminGuard,
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const first = ctx.args?.[0];
      if (!first) return ctx.panel('↪️ منع التوجيه', [kv('الحالة', statusText(cur.antiForward))]);
      const toggle = normalizeToggle(first);
      if (toggle === null) return ctx.reply('الصيغة: .توجيه تشغيل | ايقاف');
      ctx.groups.update(ctx.jid, { antiForward: toggle });
      return ctx.panel('↪️ منع التوجيه', [kv('الحالة', statusText(toggle))]);
    }
  },
  {
    id: 'autoReply',
    name: 'رد',
    aliases: ['ردود_تلقائيه', 'ردود_تلقائية', 'رد_تلقائي', 'autoreply'],
    category: 'admin',
    description: 'ردود تلقائية بكلمات مفتاحية في المجموعة',
    usage: '.رد | .رد كلمة | الرد | .رد حذف كلمة',
    ...adminGuard,
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const replies = cur.autoReplies && typeof cur.autoReplies === 'object' ? cur.autoReplies : {};
      const rest = String(ctx.rest || '').trim();
      if (!rest) {
        const entries = Object.entries(replies);
        return ctx.panel('💬 الردود التلقائية', [
          entries.length ? `${entries.length} رد محفوظ:` : 'ما فيه ردود تلقائية.',
          ...entries.slice(0, 15).map(([k, v]) => `• ${k} ← ${truncate(String(v), 60)}`),
          DIVIDER,
          'إضافة: .رد الكلمة | الرد المناسب',
          'حذف: .رد حذف الكلمة'
        ]);
      }
      const delMatch = rest.match(/^(?:حذف|احذف|مسح)\s+([\s\S]+)$/);
      if (delMatch) {
        const key = normalizeArabic(delMatch[1]);
        if (!replies[key]) return ctx.reply('ما فيه رد بهذي الكلمة.');
        const next = { ...replies };
        delete next[key];
        ctx.groups.update(ctx.jid, { autoReplies: next });
        return ctx.panel('💬 الردود التلقائية', [`✅ تم حذف الرد عن «${key}».`]);
      }
      const m = rest.match(/^([^|｜\n=>-]+?)\s*(?:\||｜|=|=>|->|←)\s*([\s\S]+)$/);
      if (!m) return ctx.reply('الصيغة: .رد الكلمة | الرد المناسب — أو .رد حذف الكلمة');
      const trigger = normalizeArabic(m[1]);
      const reply = String(m[2]).trim();
      if (trigger.length < 2) return ctx.reply('الكلمة المفتاحية قصيرة جدًا (حرفين على الأقل).');
      if (!reply) return ctx.reply('اكتب الرد بعد الفاصل |');
      if (Object.keys(replies).length >= 50 && !replies[trigger]) return ctx.reply('وصلت الحد الأقصى (50 ردًا). احذف واحدًا أولًا.');
      const next = { ...replies, [trigger]: reply.slice(0, 500) };
      ctx.groups.update(ctx.jid, { autoReplies: next });
      return ctx.panel('💬 الردود التلقائية', [
        `✅ تم حفظ الرد عن «${trigger}».`,
        `الرد: ${truncate(reply, 200)}`
      ]);
    }
  },
  {
    id: 'notes',
    name: 'ملاحظه',
    aliases: ['ملاحظات', 'الملاحظات', 'ملاحظة', 'note', 'notes'],
    category: 'admin',
    description: 'ملاحظات المجموعة: إضافة/عرض/حذف ملاحظة',
    usage: '.ملاحظه | .ملاحظه اضف عنوان | النص | .ملاحظه عنوان | .ملاحظه حذف عنوان',
    ...adminGuard,
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const notes = cur.notes && typeof cur.notes === 'object' ? cur.notes : {};
      const rest = String(ctx.rest || '').trim();
      if (!rest) {
        const keys = Object.keys(notes);
        return ctx.panel('🗒️ ملاحظات المجموعة', [
          keys.length ? `${keys.length} ملاحظة:` : 'ما فيه ملاحظات محفوظة.',
          ...keys.slice(0, 20).map((k) => `• ${k}`),
          DIVIDER,
          'إضافة: .ملاحظه اضف العنوان | النص',
          'عرض: .ملاحظه العنوان — حذف: .ملاحظه حذف العنوان'
        ]);
      }
      const delMatch = rest.match(/^(?:حذف|احذف|مسح)\s+([\s\S]+)$/);
      if (delMatch) {
        const title = String(delMatch[1]).trim().slice(0, 60);
        if (!notes[title]) return ctx.reply('ما فيه ملاحظة بهذا العنوان.');
        const next = { ...notes };
        delete next[title];
        ctx.groups.update(ctx.jid, { notes: next });
        return ctx.panel('🗒️ ملاحظات المجموعة', [`✅ تم حذف «${title}».`]);
      }
      const addMatch = rest.match(/^(?:اضف|أضف|اضافه|إضافة|احفظ|حفظ)?\s*([^|｜\n]{1,60})\s*[|｜]\s*([\s\S]+)$/);
      if (addMatch) {
        const title = String(addMatch[1]).trim();
        const body = String(addMatch[2]).trim();
        if (!title || !body) return ctx.reply('اكتب العنوان والنص مفصولين بـ |');
        if (Object.keys(notes).length >= 50 && !notes[title]) return ctx.reply('وصلت الحد الأقصى (50 ملاحظة).');
        const next = { ...notes, [title]: body.slice(0, 500) };
        ctx.groups.update(ctx.jid, { notes: next });
        return ctx.panel('🗒️ ملاحظات المجموعة', [`✅ تم حفظ «${title}».`, DIVIDER, truncate(body, 200)]);
      }
      const title = rest.slice(0, 60);
      if (!notes[title]) return ctx.reply('ما لقيت ملاحظة بهذا العنوان. اكتب .ملاحظه لعرض القائمة.');
      return ctx.panel(`🗒️ ${title}`, [String(notes[title])]);
    }
  },
  {
    id: 'report',
    name: 'بلاغ',
    aliases: ['ابلاغ', 'إبلاغ', 'تبليغ', 'report'],
    category: 'admin',
    groupOnly: true,
    description: 'بلاغ للمشرفين عن رسالة (رد على الرسالة واكتب السبب)',
    usage: '.بلاغ السبب (رد على الرسالة)',
    async run(ctx) {
      if (!ctx.quotedId || !ctx.quotedParticipant) {
        return ctx.reply('رد على الرسالة اللي تبي تبلّغ عنها واكتب: .بلاغ السبب');
      }
      const admins = participantMentions(ctx.metadata).filter((p) => p.admin);
      if (!admins.length) return ctx.reply('ما لقيت مشرفين في المجموعة.');
      const reason = truncate(String(ctx.rest || '').trim() || 'بدون سبب', 200);
      const quotedText = ctx.quoted ? extractMessageText(ctx.quoted) : '';
      const reporter = ctx.memberMention
        ? ctx.memberMention(ctx.sender)
        : { text: `@${jidUser(ctx.sender)}`, jids: [ctx.sender] };
      const offender = ctx.memberMention
        ? ctx.memberMention(ctx.quotedSender || ctx.quotedParticipant)
        : { text: `@${jidUser(ctx.quotedParticipant)}`, jids: [ctx.quotedParticipant] };
      const adminMentions = admins.map((a) => a.jid);
      const adminNames = admins.map((a) => a.name || a.mention).join('، ');
      const lines = [
        `🚩 بلاغ جديد`,
        `👤 المبلّغ: ${reporter.text}`,
        `🎯 على رسالة: ${offender.text}`,
        `📝 السبب: ${reason}`,
        quotedText ? `💬 نص الرسالة: ${truncate(quotedText, 120)}` : null,
        DIVIDER,
        `— المشرفون: ${adminNames}`
      ].filter(Boolean);
      const mentions = [...new Set([...(reporter.jids || []), ...(offender.jids || []), ...adminMentions])];
      return ctx.reply(frame('🚩 بلاغ', lines), { mentions });
    }
  },
  {
    id: 'dailyDigest',
    name: 'ملخص_يومي',
    aliases: ['ملخص يومي', 'الملخص_اليومي', 'ملخص_المجموعه', 'digest'],
    category: 'admin',
    description: 'ملخص يومي للمجموعة: عدد الرسائل وأكثر المشاركين (آخر اليوم)',
    usage: '.ملخص_يومي تشغيل | .ملخص_يومي ايقاف',
    ...adminGuard,
    async run(ctx) {
      const cur = ctx.groups.get(ctx.jid);
      const first = ctx.args?.[0];
      if (!first) return ctx.panel('📊 الملخص اليومي', [kv('الحالة', statusText(cur.dailyDigest))]);
      const toggle = normalizeToggle(first);
      if (toggle === null) return ctx.reply('الصيغة: .ملخص_يومي تشغيل | ايقاف');
      ctx.groups.update(ctx.jid, { dailyDigest: toggle });
      return ctx.panel('📊 الملخص اليومي', [
        kv('الحالة', statusText(toggle)),
        'يُرسل الملخص للمجموعة آخر اليوم (بتوقيت عدن).'
      ]);
    }
  },
  {
    id: 'poll',
    name: 'تصويت',
    aliases: ['استفتاء', 'استطلاع', 'poll'],
    category: 'admin',
    groupOnly: true,
    description: 'استفتاء واتساب الأصلي في المجموعة',
    usage: '.تصويت السؤال | خيار | خيار',
    async run(ctx) {
      if (!ctx.isGroup) return ctx.reply('التصويت للمجموعات فقط.');
      const raw = String(ctx.rest || '').trim();
      if (!raw) return ctx.reply('الصيغة: .تصويت السؤال | خيار | خيار');
      const parts = raw.split(/[|｜\n]/).map((s) => s.trim()).filter(Boolean);
      const question = parts[0] || '';
      const options = [...new Set(parts.slice(1))].slice(0, 12);
      if (!question || options.length < 2) {
        return ctx.reply('الصيغة: .تصويت السؤال | خيار أول | خيار ثاني (خيارين على الأقل)');
      }
      const block = {
        poll: {
          name: question.slice(0, 250),
          values: options.map((o) => o.slice(0, 100)),
          selectableCount: 1
        }
      };
      try {
        if (typeof ctx.sock?.sendMessage === 'function') {
          await ctx.sock.sendMessage(ctx.jid, block, { quoted: ctx.msg });
          return null;
        }
        if (typeof ctx.outbound?.send === 'function') {
          await ctx.outbound.send(ctx.jid, block, { quoted: ctx.msg });
          return null;
        }
      } catch (err) {
        ctx.logger?.debug?.({ err: err?.message }, 'فشل إرسال التصويت الأصلي');
      }
      // بديل نصي لو رفض العميل التصويت الأصلي
      const list = options.map((o, i) => `${i + 1}. ${o}`).join('\n');
      return ctx.reply(frame('📊 تصويت', [`${question}`, DIVIDER, list]));
    }
  }
];
