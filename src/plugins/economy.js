/**
 * ملف: src/plugins/economy.js
 * الوظيفة: أوامر الاقتصاد والألعاب الاجتماعية: الملف الشخصي، العمل، الجريمة،
 *         السرقة، الهدية، الحماية، الرصيد، الخبرة، التحويل، والترتيب.
 * كل الردود بإطارات مزخرفة وأزرار تفاعلية (بلا تكرار اسم المطوّر في التذييل).
 */

import { DIVIDER, kv } from '../lib/frames.js';
import { formatNumber, extractTargetJid, parsePositiveInt, jidUser } from '../lib/text.js';
import { formatDuration } from '../lib/ratelimit.js';
import { levelOf, rollWork, rollGift, rollCrime, rollSteal } from '../data/economy.js';
import { sameUser } from '../lib/permissions.js';

const mention = (jid) => `@${jidUser(jid)}`;
const mentionOf = (ctx, jid) => {
  if (ctx?.memberMention) return ctx.memberMention(jid);
  return { text: mention(jid), jids: jid ? [jid] : [] };
};
const targetKeyOf = (ctx, jid) => (ctx?.memberKey ? ctx.memberKey(jid) || jid : jid);

/** ردّ انتظار موحّد لفترات التباطؤ */
function cooldownReply(ctx, ms) {
  return ctx.panel('⏳ انتظر شوي', [`تبقى ${formatDuration(ms)} ثم جرّب مرة ثانية`]);
}

/** وصف حالة الحماية */
function shieldLabel(active) {
  return active ? '🛡️ مفعّلة' : '❌ بدون حماية';
}

/** يستخرج أول رقم موجب من وسائط الأمر (للمبالغ) */
function parseAmount(ctx) {
  for (const token of ctx.args || []) {
    const n = parsePositiveInt(token);
    if (n) return n;
  }
  return null;
}

export const economyCommands = [
  {
    id: 'profile',
    name: 'ملفي',
    aliases: ['حسابي', 'بروفايلي', 'بروفايل', 'ملفي_الشخصي', 'profile'],
    category: 'economy',
    description: 'ملفك: المستوى، النقاط، الذهب، الجواهر والحماية',
    usage: '.ملفي',
    async run(ctx) {
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const lvl = levelOf(u.xp, ctx.cfg.economy.xpPerLevel);
      const nextAt = lvl * ctx.cfg.economy.xpPerLevel;
      const shield = ctx.economy.hasShield(ctx.groupId, ctx.sender);
      const me = mentionOf(ctx, ctx.sender);
      const lines = [
        `👤 العضو: ${me.text}`,
        kv('المستوى', `${lvl} (${formatNumber(u.xp)} / ${formatNumber(nextAt)} خبرة)`),
        kv('الرصيد', `${formatNumber(u.gold)} جولد 🪙`),
        kv('الجواهر', `${formatNumber(u.gems || 0)} 💎`),
        kv('الحماية', shieldLabel(shield)),
        kv('التحذيرات', formatNumber(u.warns || 0))
      ];
      return ctx.panel('👤 ملفك', lines, {
        footer: 'وش تبي تسوي؟',
        buttons: [
          { id: 'cmd:work', text: '📋 عمل' },
          { id: 'cmd:gift', text: '📋 هديه' },
          { id: 'cmd:gold', text: '📋 رصيد' },
          { id: 'cmd:top', text: '📋 المتصدرين' }
        ],
        mentions: me.jids
      });
    }
  },
  {
    id: 'work',
    name: 'عمل',
    aliases: ['اشتغل', 'شغل', 'اشتغال', 'ابدا_العمل', 'work'],
    category: 'economy',
    description: 'اكسب جولد ونقاط خبرة كل فترة',
    usage: '.عمل',
    async run(ctx) {
      const now = ctx.now();
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const left = (u.lastWork || 0) + ctx.cfg.economy.workCooldownMs - now;
      if (left > 0) return cooldownReply(ctx, left);
      const r = rollWork();
      ctx.economy.addGold(ctx.groupId, ctx.sender, r.gold);
      ctx.economy.addXp(ctx.groupId, ctx.sender, r.xp);
      ctx.economy.setUser(ctx.groupId, ctx.sender, { lastWork: now });
      // 1.11.0: تقدّم مهمة «اشتغل مرتين»
      try {
        ctx.economy.addMissionProgress?.(ctx.groupId, ctx.sender, 'work', 1, now);
      } catch {
        // تقدّم المهام تحسيني
      }
      return ctx.panel('💼 تمّت المهمة', [
        `اشتغلت وحصلت ${formatNumber(r.gold)} جولد و${formatNumber(r.xp)} نقطة خبرة.`,
        `رصيدك الآن: ${formatNumber(ctx.economy.getUser(ctx.groupId, ctx.sender).gold)} جولد`
      ], {
        buttons: [
          { id: 'cmd:work', text: '📋 مرة ثانية' },
          { id: 'cmd:profile', text: '📋 ملفي' }
        ]
      });
    }
  },
  {
    id: 'crime',
    name: 'جريمه',
    aliases: ['جريمة', 'سرقة_خطر', 'crime'],
    category: 'economy',
    description: 'مخاطرة: تربح أو تنقبض عليك',
    usage: '.جريمه',
    async run(ctx) {
      const now = ctx.now();
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const left = (u.lastCrime || 0) + ctx.cfg.economy.crimeCooldownMs - now;
      if (left > 0) return cooldownReply(ctx, left);
      const r = rollCrime();
      ctx.economy.setUser(ctx.groupId, ctx.sender, { lastCrime: now });
      if (r.success) {
        ctx.economy.addGold(ctx.groupId, ctx.sender, r.gold);
        ctx.economy.addXp(ctx.groupId, ctx.sender, r.xp);
        return ctx.panel('💼 نجحت العملية', [`ربحت ${formatNumber(r.gold)} جولد و${formatNumber(r.xp)} نقطة خبرة.`], {
          buttons: [{ id: 'cmd:crime', text: '📋 مرة ثانية' }]
        });
      }
      ctx.economy.addGold(ctx.groupId, ctx.sender, -r.gold);
      return ctx.panel('🚓 انقبض عليك', [`غرامة ${formatNumber(r.gold)} جولد.`], {
        buttons: [{ id: 'cmd:profile', text: '📋 ملفي' }]
      });
    }
  },
  {
    id: 'steal',
    name: 'سرقه',
    aliases: ['اسرق', 'سرق', 'اسرقلي', 'سرقة', 'steal'],
    category: 'economy',
    description: 'حاول تسرق جولد من عضو (رد على رسالته أو أشر عليه)',
    usage: '.سرقه @عضو',
    groupOnly: true,
    async run(ctx) {
      const target = extractTargetJid({
        mentioned: ctx.mentions,
        quotedParticipant: ctx.quotedSender || ctx.quotedParticipant,
        sender: ctx.sender
      });
      if (!target) return ctx.reply(`حدد مين تبي تسرق: رد على رسالته أو اكتب ${ctx.cfg.prefixes[0]}سرقه @عضو`);
      const targetKey = targetKeyOf(ctx, target);
      if (sameUser(targetKey, ctx.sender)) return ctx.reply('ما تقدر تسرق نفسك.');
      const mm = mentionOf(ctx, targetKey);
      const now = ctx.now();
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const left = (u.lastSteal || 0) + ctx.cfg.economy.stealCooldownMs - now;
      if (left > 0) return cooldownReply(ctx, left);
      if (ctx.economy.hasShield(ctx.groupId, targetKey)) {
        return ctx.panel('🛡️ محمي', ['هذا الشخص عنده حماية، ما يمكنك تسرقه.'], { mentions: mm.jids });
      }
      const targetUser = ctx.economy.getUser(ctx.groupId, targetKey);
      const r = rollSteal({ targetGold: targetUser.gold || 0 });
      ctx.economy.setUser(ctx.groupId, ctx.sender, { lastSteal: now });
      if (r.success && r.amount > 0) {
        ctx.economy.addGold(ctx.groupId, targetKey, -r.amount);
        ctx.economy.addGold(ctx.groupId, ctx.sender, r.amount);
        ctx.economy.addXp(ctx.groupId, ctx.sender, 15);
        return ctx.panel('🕵️ نجحت السرقة', [`سرقت ${formatNumber(r.amount)} جولد من ${mm.text}.`], {
          mentions: mm.jids
        });
      }
      if (r.success) return ctx.panel('🕵️ السرقة', [`${mm.text} ما عنده جولد كافي للسرقة.`], { mentions: mm.jids });
      ctx.economy.addGold(ctx.groupId, ctx.sender, -r.compensation);
      return ctx.panel('🚨 فشلت السرقة', [`تعويض ${formatNumber(r.compensation)} جولد لـ${mm.text}.`], {
        mentions: mm.jids
      });
    }
  },
  {
    id: 'gift',
    name: 'هديه',
    aliases: ['هدية', 'اهداء', 'اهداني', 'هبة', 'gift'],
    category: 'economy',
    description: 'هدية عشوائية من البوت (كل 8 ساعات)',
    usage: '.هديه',
    async run(ctx) {
      const now = ctx.now();
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const left = (u.lastGift || 0) + ctx.cfg.economy.giftCooldownMs - now;
      if (left > 0) return cooldownReply(ctx, left);
      const r = rollGift();
      ctx.economy.addGold(ctx.groupId, ctx.sender, r.gold);
      ctx.economy.addXp(ctx.groupId, ctx.sender, r.xp);
      ctx.economy.setUser(ctx.groupId, ctx.sender, { lastGift: now });
      return ctx.panel('🎁 هديتك', [`${formatNumber(r.gold)} جولد و${formatNumber(r.xp)} نقطة خبرة.`], {
        buttons: [
          { id: 'cmd:daily', text: '📋 اليومي' },
          { id: 'cmd:profile', text: '📋 ملفي' }
        ]
      });
    }
  },
  {
    id: 'shield',
    name: 'حمايه',
    aliases: ['حماية', 'درع', 'shield'],
    category: 'economy',
    description: 'اشترِ حماية تمنع سرقتك لمدة يوم',
    usage: '.حمايه',
    async run(ctx) {
      const now = ctx.now();
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      if ((u.shieldUntil || 0) > now) {
        return ctx.panel('🛡️ الحماية', [`عندك حماية فعّالة باقي لها ${formatDuration(u.shieldUntil - now)}.`]);
      }
      const cost = ctx.cfg.economy.shieldCost;
      if ((u.gold || 0) < cost) {
        return ctx.panel('🛡️ الحماية', [`الحماية تكلف ${formatNumber(cost)} جولد، ومعك ${formatNumber(u.gold || 0)}.`], {
          buttons: [{ id: 'cmd:shop', text: '📋 المتجر' }]
        });
      }
      ctx.economy.addGold(ctx.groupId, ctx.sender, -cost);
      ctx.economy.setUser(ctx.groupId, ctx.sender, { shieldUntil: now + ctx.cfg.economy.shieldDurationMs });
      return ctx.panel('🛡️ تم تفعيل الحماية', [`لمدة ${formatDuration(ctx.cfg.economy.shieldDurationMs)}`]);
    }
  },
  {
    id: 'gold',
    name: 'رصيد',
    aliases: ['جولد', 'فلوس', 'رصيدي', 'فلوسي', 'جولدي', 'gold'],
    category: 'economy',
    description: 'عرض رصيدك من الجولد والجواهر',
    usage: '.رصيد',
    async run(ctx) {
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      return ctx.panel('💰 الرصيد', [
        kv('جولد', `${formatNumber(u.gold || 0)} 🪙`),
        kv('جواهر', `${formatNumber(u.gems || 0)} 💎`)
      ], {
        buttons: [
          { id: 'cmd:daily', text: '📋 اليومي' },
          { id: 'cmd:shop', text: '📋 المتجر' }
        ]
      });
    }
  },
  {
    id: 'xp',
    name: 'نقاط',
    aliases: ['خبره', 'خبرة', 'نقاطي', 'خبرتي', 'مستواي', 'xp'],
    category: 'economy',
    description: 'عرض نقاط الخبرة والمستوى',
    usage: '.نقاط',
    async run(ctx) {
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const lvl = levelOf(u.xp, ctx.cfg.economy.xpPerLevel);
      return ctx.panel('⭐ نقاط الخبرة', [`الخبرة: ${formatNumber(u.xp)}`, `المستوى: ${lvl}`], {
        buttons: [
          { id: 'cmd:profile', text: '📋 ملفي' },
          { id: 'cmd:work', text: '📋 عمل' }
        ]
      });
    }
  },
  {
    id: 'transfer',
    name: 'تحويل',
    aliases: ['حول', 'اعطي', 'حوللي', 'transfer'],
    category: 'economy',
    description: 'حوّل جولد لعضو آخر',
    usage: '.تحويل @عضو 100',
    groupOnly: true,
    async run(ctx) {
      const target = extractTargetJid({
        mentioned: ctx.mentions,
        quotedParticipant: ctx.quotedSender || ctx.quotedParticipant,
        sender: ctx.sender
      });
      const amount = parseAmount(ctx);
      if (!target || !amount) {
        return ctx.reply(`الصيغة: ${ctx.cfg.prefixes[0]}تحويل @عضو 100`);
      }
      const targetKey = targetKeyOf(ctx, target);
      if (sameUser(targetKey, ctx.sender)) return ctx.reply('ما تقدر تحوّل لنفسك.');
      const mm = mentionOf(ctx, targetKey);
      const now = ctx.now();
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const left = (u.lastTransfer || 0) + ctx.cfg.economy.transferCooldownMs - now;
      if (left > 0) return cooldownReply(ctx, left);
      const res = ctx.economy.transfer(ctx.groupId, ctx.sender, targetKey, amount);
      if (!res.ok) {
        if (res.reason === 'amount_too_small') {
          return ctx.reply(`أقل مبلغ للتحويل ${formatNumber(ctx.cfg.economy.minTransfer)} جولد.`);
        }
        return ctx.reply('رصيدك ما يكفي للتحويل.');
      }
      ctx.economy.setUser(ctx.groupId, ctx.sender, { lastTransfer: now });
      return ctx.panel('💸 تحويل', [`حوّلت ${formatNumber(amount)} جولد لـ${mm.text}.`], {
        mentions: mm.jids
      });
    }
  },
  {
    id: 'top',
    name: 'ترتيب',
    aliases: ['متصدرين', 'المتصدرين', 'الترتيب', 'لوحه', 'top'],
    category: 'economy',
    description: 'أفضل 10 أعضاء في المجموعة',
    usage: '.ترتيب',
    groupOnly: true,
    async run(ctx) {
      const list = ctx.economy.leaderboard(ctx.groupId, 10);
      if (!list.length) return ctx.panel('🏆 الترتيب', ['ما فيه أحد في الترتيب بعد.']);
      const medals = ['🥇', '🥈', '🥉'];
      const mentionJids = [];
      const lines = list.map((e, i) => {
        const badge = medals[i] || `${i + 1}.`;
        const mm = mentionOf(ctx, e.jid);
        for (const j of mm.jids) mentionJids.push(j);
        return `${badge} ${mm.text} — ${formatNumber(e.xp)} نقطة (${formatNumber(e.gold)} جولد)`;
      });
      return ctx.panel('🏆 المتصدرين', lines, {
        buttons: [
          { id: 'cmd:profile', text: '📋 ملفي' },
          { id: 'cmd:work', text: '📋 عمل' }
        ],
        mentions: [...new Set(mentionJids)]
      });
    }
  }
];

export { DIVIDER };
