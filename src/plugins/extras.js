/**
 * ملف: src/plugins/extras.js
 * الوظيفة: إضافات 1.8.0 المستوحاة من أفكار LoliBot-MD (بإعادة كتابة عربية
 *         ومنطق مستقل، بلا NSFW): سلوت (لعبة حظ)، ترميز Base64، مولّد كلمة
 *         سر، تغيير اسم المجموعة ووصفها، تجديد رابط الدعوة، وقائمة المشرفين.
 */

import { DIVIDER, kv } from '../lib/frames.js';
import { normalizeArabic, normalizeDigits, jidUser, truncate } from '../lib/text.js';
import { createMemberDirectory } from '../lib/members.js';

/** رموز ماكينة السلوت */
export const SLOT_SYMBOLS = ['🍒', '🍋', '🍉', '⭐', '💎', '7️⃣'];

/** يدير عجلة السلوت (يقبل مولّد أرقام للاختبارات) */
export function spinSlots(rng = Math.random) {
  return [0, 1, 2].map(() => SLOT_SYMBOLS[Math.floor(rng() * SLOT_SYMBOLS.length) % SLOT_SYMBOLS.length]);
}

/** يحدد نتيجة السلوت: ثلاث متشابهة / اثنتان / خسارة */
export function slotOutcome(spin) {
  const [a, b, c] = spin;
  if (a === b && b === c) return { tier: 'jackpot', label: '🎉 جاكبوت! ثلاث متشابهة' };
  if (a === b || b === c || a === c) return { tier: 'win', label: '✨ ربحت! اثنتان متشابهتان' };
  return { tier: 'lose', label: '😅 ما ربحت هالمرة، جرّب مرة ثانية' };
}

/** ترميز نص إلى Base64 (يدعم UTF-8 العربي) */
export function encodeBase64(text) {
  return Buffer.from(String(text ?? ''), 'utf8').toString('base64');
}

/** فك ترميز Base64؛ يرجع null إذا النص غير صالح */
export function decodeBase64(text) {
  const clean = String(text ?? '').replace(/\s+/g, '');
  if (!clean || !/^[A-Za-z0-9+/=_-]+$/.test(clean)) return null;
  try {
    const buf = Buffer.from(clean, 'base64');
    if (!buf.length) return null;
    return buf.toString('utf8');
  } catch {
    return null;
  }
}

const PASSWORD_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?';

/** يولّد كلمة سر عشوائية بطول محدّد (8 إلى 64) */
export function generatePassword(length = 16, rng = Math.random) {
  const n = Math.min(64, Math.max(8, Math.trunc(Number(length) || 16)));
  let out = '';
  for (let i = 0; i < n; i += 1) {
    out += PASSWORD_CHARS[Math.floor(rng() * PASSWORD_CHARS.length) % PASSWORD_CHARS.length];
  }
  return out;
}

const adminGuard = { groupOnly: true, adminOnly: true };

const statusFail = (what, err) => `تعذّر ${what}: ${truncate(String(err?.message || 'سبب غير معروف'), 80)}`;

export const extrasCommands = [
  {
    id: 'slot',
    name: 'سلوت',
    aliases: ['ماكينه', 'ماكينة', 'slot', 'slots'],
    category: 'fun',
    description: 'لعبة ماكينة حظ (سلوت) بثلاث خانات',
    usage: '.سلوت',
    async run(ctx) {
      const spin = spinSlots();
      const res = slotOutcome(spin);
      return ctx.panel('🎰 ماكينة السلوت', [
        `|  ${spin.join('  |  ')}  |`,
        DIVIDER,
        res.label
      ], {
        buttons: [
          { id: 'cmd:slot', text: '📋 مرة ثانية' },
          { id: 'cmd:menu', text: '📋 القائمة' }
        ]
      });
    }
  },
  {
    id: 'encode',
    name: 'ترميز',
    aliases: ['base64', 'فك_ترميز', 'تشفير_نص', 'اكواد'],
    category: 'tools',
    description: 'ترميز/فك ترميز Base64 لأي نص (يدعم العربي)',
    usage: '.ترميز تشفير مرحبا | .ترميز فك <نص>',
    async run(ctx) {
      const first = normalizeArabic(ctx.args[0] || '');
      const decode = ['فك', 'فك الترميز', 'decode'].includes(first);
      const encode = ['تشفير', 'ترميز', 'encode'].includes(first);
      const payload = encode || decode ? ctx.args.slice(1).join(' ').trim() : ctx.rest;
      if (!payload) {
        return ctx.reply('الصيغة: .ترميز تشفير <نص> | .ترميز فك <نص Base64>');
      }
      if (decode) {
        const out = decodeBase64(payload);
        if (out === null) return ctx.reply('النص هذا مو Base64 صحيح.');
        return ctx.panel('🔓 فك الترميز', [`المدخل: ${truncate(payload, 120)}`, `الناتج: ${truncate(out, 600)}`], {
          buttons: [{ id: 'cmd:encode', text: '📋 ترميز آخر' }]
        });
      }
      const out = encodeBase64(payload);
      return ctx.panel('🔐 ترميز Base64', [`النص: ${truncate(payload, 120)}`, `المشفّر: ${truncate(out, 600)}`], {
        buttons: [{ id: 'cmd:menu', text: '📋 القائمة' }]
      });
    }
  },
  {
    id: 'password',
    name: 'كلمه_سر',
    aliases: ['كلمة_سر', 'كلمه سر', 'كلمة سر', 'مولد_كلمات', 'password', 'passgen'],
    category: 'tools',
    description: 'مولّد كلمة سر عشوائية قوية',
    usage: '.كلمه_سر 16',
    async run(ctx) {
      const len = normalizeDigits(String(ctx.args[0] || '')).replace(/[^\d]/g, '') || '16';
      const pass = generatePassword(Number(len));
      return ctx.panel('🔑 كلمة سر مقترحة', [
        kv('الطول', String(pass.length)),
        `\`${pass}\``,
        'احفظها في مدير كلمات مرور ولا تشاركها.'
      ], {
        buttons: [{ id: 'cmd:password', text: '📋 كلمة أخرى' }]
      });
    }
  },
  {
    id: 'groupName',
    name: 'اسم',
    aliases: ['اسم_المجموعه', 'اسم_المجموعة', 'اسم مجموعه', 'تسميه_المجموعه', 'setname'],
    category: 'admin',
    description: 'تغيير اسم المجموعة (للمشرفين)',
    usage: '.اسم_المجموعه <الاسم الجديد>',
    ...adminGuard,
    async run(ctx) {
      const name = String(ctx.rest || '').trim();
      if (!name) return ctx.reply('اكتب الاسم الجديد بعد الأمر: .اسم_المجموعه اسم المجموعة');
      if (name.length > 100) return ctx.reply('الاسم طويل، خله أقل من 100 حرف.');
      try {
        await ctx.sock.groupUpdateSubject(ctx.jid, name);
        return ctx.panel('🏷️ اسم المجموعة', [`تم تغيير الاسم إلى: ${name}`]);
      } catch (err) {
        return ctx.reply(statusFail('تغيير اسم المجموعة', err));
      }
    }
  },
  {
    id: 'groupDesc',
    name: 'وصف',
    aliases: ['وصف_المجموعه', 'وصف_المجموعة', 'وصف مجموعه', 'تغيير_الوصف', 'setdesc'],
    category: 'admin',
    description: 'تغيير وصف المجموعة (للمشرفين)',
    usage: '.وصف_المجموعه <الوصف>',
    ...adminGuard,
    async run(ctx) {
      const desc = String(ctx.rest || '').trim();
      if (!desc) return ctx.reply('اكتب الوصف بعد الأمر: .وصف_المجموعه وصف جديد');
      if (desc.length > 500) return ctx.reply('الوصف طويل، خله أقل من 500 حرف.');
      try {
        await ctx.sock.groupUpdateDescription(ctx.jid, desc);
        return ctx.panel('📝 وصف المجموعة', [`تم تحديث الوصف: ${truncate(desc, 200)}`]);
      } catch (err) {
        return ctx.reply(statusFail('تغيير وصف المجموعة', err));
      }
    }
  },
  {
    id: 'resetLink',
    name: 'تجديد',
    aliases: ['اعاده_الرابط', 'اعادة_الرابط', 'تجديد_الرابط', 'رابط_جديد', 'resetlink', 'revoke'],
    category: 'admin',
    description: 'تجديد رابط دعوة المجموعة (يبطل القديم)',
    usage: '.اعاده_الرابط',
    ...adminGuard,
    async run(ctx) {
      try {
        const code = await ctx.sock.groupRevokeInvite(ctx.jid);
        if (!code) return ctx.reply('ما رجع رابط جديد من واتساب.');
        return ctx.panel('🔄 رابط الدعوة الجديد', [
          `https://chat.whatsapp.com/${code}`,
          'الرابط القديم صار غير صالح.'
        ]);
      } catch (err) {
        return ctx.reply(statusFail('تجديد رابط المجموعة', err));
      }
    }
  },
  {
    id: 'staff',
    name: 'مشرفين',
    aliases: ['المشرفين', 'الادمينات', 'اداره_المجموعه', 'staff'],
    category: 'admin',
    description: 'عرض مشرفي المجموعة',
    usage: '.مشرفين',
    groupOnly: true,
    async run(ctx) {
      const members = ctx.members?.all ? ctx.members : createMemberDirectory({ metadata: ctx.metadata });
      const admins = members.admins();
      if (!admins.length) return ctx.reply('ما لقيت مشرفين في بيانات المجموعة.');
      const mentions = [];
      const lines = admins.slice(0, 30).map((a, i) => {
        const mm = members.mentionOf(a.key || a.jid);
        for (const j of mm.jids) mentions.push(j);
        return `${i + 1}. ${mm.text}`;
      });
      return ctx.reply(
        `🛡️ مشرفو المجموعة (${admins.length}):\n${lines.join('\n')}`,
        { mentions: [...new Set(mentions)] }
      );
    }
  }
];
