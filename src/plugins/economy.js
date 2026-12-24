import { formatNumber, extractTargetJid, parsePositiveInt, jidUser } from '../lib/text.js';
import { formatDuration } from '../lib/ratelimit.js';
import { levelOf, rollWork, rollGift, rollCrime, rollSteal } from '../data/economy.js';
import { sameUser } from '../lib/permissions.js';

const mention = (jid) => `@${jidUser(jid)}`;

function cooldownReply(ctx, ms) {
  return ctx.reply(`انتظر ${formatDuration(ms)} وبعدين جرب مرة ثانية.`);
}

function shieldLabel(active) {
  return active ? '🛡️ مفعّلة' : '❌ بدون حماية';
}

export const economyCommands = [
  {
    id: 'profile',
    name: 'ملفي',
    aliases: ['حسابي', 'بروفايل'],
    category: 'economy',
    description: 'ملفك: المستوى، النقاط، الذهب والحماية',
    usage: '.ملفي',
    async run(ctx) {
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const lvl = levelOf(u.xp, ctx.cfg.economy.xpPerLevel);
      const nextAt = lvl * ctx.cfg.economy.xpPerLevel;
      const shield = ctx.economy.hasShield(ctx.groupId, ctx.sender);
      const lines = [
        `*ملف ${mention(ctx.sender)}*`,
        `المستوى: ${lvl} (${formatNumber(u.xp)} / ${formatNumber(nextAt)} نقطة خبرة)`,
        `الرصيد: ${formatNumber(u.gold)} جولد`,
        `الحماية: ${shieldLabel(shield)}`,
        `التحذيرات: ${formatNumber(u.warns || 0)}`
      ];
      return ctx.replyButtons({
        title: `${ctx.cfg.botName} — ملفك`,
        body: lines.join('\n'),
        footer: 'وش تبي تسوي؟',
        buttons: [
          { id: 'cmd:work', text: 'اشتغل' },
          { id: 'cmd:gift', text: 'هدية اليوم' },
          { id: 'cmd:top', text: 'المتصدرين' }
        ]
      });
    }
  },
  {
    id: 'work',
    name: 'عمل',
    aliases: ['اشتغل', 'شغل'],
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
      return ctx.replyButtons({
        title: 'تمّت المهمة',
        body: `اشتغلت وحصلت ${formatNumber(r.gold)} جولد و${formatNumber(r.xp)} نقطة خبرة.`,
        footer: `رصيدك الآن: ${formatNumber(ctx.economy.getUser(ctx.groupId, ctx.sender).gold)} جولد`,
        buttons: [
          { id: 'cmd:work', text: 'مرة ثانية' },
          { id: 'cmd:profile', text: 'ملفي' }
        ]
      });
    }
  },
  {
    id: 'crime',
    name: 'جريمه',
    aliases: ['جريمة', 'سرقة_خطر'],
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
        return ctx.reply(`💼 نجحت العملية! ربحت ${formatNumber(r.gold)} جولد و${formatNumber(r.xp)} نقطة خبرة.`);
      }
      ctx.economy.addGold(ctx.groupId, ctx.sender, -r.gold);
      return ctx.reply(`🚓 انقبض عليك! غرامة ${formatNumber(r.gold)} جولد.`);
    }
  },
  {
    id: 'steal',
    name: 'سرقه',
    aliases: ['اسرق', 'سرقة'],
    category: 'economy',
    description: 'حاول تسرق جولد من عضو (رد على رسالته أو اذكرِه)',
    usage: '.سرقه @عضو',
    groupOnly: true,
    async run(ctx) {
      const target = extractTargetJid({
        mentioned: ctx.mentions,
        quotedParticipant: ctx.quotedParticipant,
        sender: ctx.sender
      });
      if (!target) return ctx.reply(`حدد مين تبي تسرق: رد على رسالته أو اكتب ${ctx.cfg.prefixes[0]}سرقه @عضو`);
      if (sameUser(target, ctx.sender)) return ctx.reply('ما تقدر تسرق نفسك.');
      const now = ctx.now();
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const left = (u.lastSteal || 0) + ctx.cfg.economy.stealCooldownMs - now;
      if (left > 0) return cooldownReply(ctx, left);
      if (ctx.economy.hasShield(ctx.groupId, target)) {
        return ctx.reply(`هذا الشخص عنده حماية 🛡️، ما يمكنك تسرقه.`);
      }
      const targetUser = ctx.economy.getUser(ctx.groupId, target);
      const r = rollSteal({ targetGold: targetUser.gold || 0 });
      ctx.economy.setUser(ctx.groupId, ctx.sender, { lastSteal: now });
      if (r.success && r.amount > 0) {
        ctx.economy.addGold(ctx.groupId, target, -r.amount);
        ctx.economy.addGold(ctx.groupId, ctx.sender, r.amount);
        ctx.economy.addXp(ctx.groupId, ctx.sender, 15);
        return ctx.reply(`🕵️ سرقت ${formatNumber(r.amount)} جولد من ${mention(target)}.`);
      }
      if (r.success) return ctx.reply(`${mention(target)} ما عنده جولد كافي للسرقة.`);
      ctx.economy.addGold(ctx.groupId, ctx.sender, -r.compensation);
      return ctx.reply(`🚨 فشلت السرقة! تعويض ${formatNumber(r.compensation)} جولد لـ${mention(target)}.`);
    }
  },
  {
    id: 'gift',
    name: 'هديه',
    aliases: ['هدية', 'يومي', 'daily'],
    category: 'economy',
    description: 'هدية يومية عشوائية من البوت',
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
      return ctx.reply(`🎁 هديتك: ${formatNumber(r.gold)} جولد و${formatNumber(r.xp)} نقطة خبرة.`);
    }
  },
  {
    id: 'shield',
    name: 'حمايه',
    aliases: ['حماية', 'درع'],
    category: 'economy',
    description: 'اشترِ حماية تمنع سرقتك لمدة يوم',
    usage: '.حمايه',
    async run(ctx) {
      const now = ctx.now();
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      if ((u.shieldUntil || 0) > now) {
        return ctx.reply(`عندك حماية فعّالة باقي لها ${formatDuration(u.shieldUntil - now)}.`);
      }
      const cost = ctx.cfg.economy.shieldCost;
      if ((u.gold || 0) < cost) {
        return ctx.reply(`الحماية تكلف ${formatNumber(cost)} جولد، ومعك ${formatNumber(u.gold || 0)}.`);
      }
      ctx.economy.addGold(ctx.groupId, ctx.sender, -cost);
      ctx.economy.setUser(ctx.groupId, ctx.sender, { shieldUntil: now + ctx.cfg.economy.shieldDurationMs });
      return ctx.reply(`🛡️ تم تفعيل الحماية لمدة ${formatDuration(ctx.cfg.economy.shieldDurationMs)}.`);
    }
  },
  {
    id: 'gold',
    name: 'رصيد',
    aliases: ['جولد', 'فلوس'],
    category: 'economy',
    description: 'عرض رصيدك من الجولد',
    usage: '.رصيد',
    async run(ctx) {
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender);
      return ctx.reply(`رصيدك: ${formatNumber(u.gold)} جولد`);
    }
  },
  {
    id: 'xp',
    name: 'نقاط',
    aliases: ['خبره', 'خبرة'],
    category: 'economy',
    description: 'عرض نقاط الخبرة والمستوى',
    usage: '.نقاط',
    async run(ctx) {
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender);
      const lvl = levelOf(u.xp, ctx.cfg.economy.xpPerLevel);
      return ctx.reply(`نقاط خبرتك: ${formatNumber(u.xp)} — المستوى ${lvl}`);
    }
  },
  {
    id: 'transfer',
    name: 'تحويل',
    aliases: ['حول', 'اعطي'],
    category: 'economy',
    description: 'حوّل جولد لعضو آخر',
    usage: '.تحويل @عضو 100',
    groupOnly: true,
    async run(ctx) {
      const target = extractTargetJid({
        mentioned: ctx.mentions,
        quotedParticipant: ctx.quotedParticipant,
        sender: ctx.sender
      });
      const amount = parseAmount(ctx);
      if (!target || !amount) {
        return ctx.reply(`الصيغة: ${ctx.cfg.prefixes[0]}تحويل @عضو 100`);
      }
      if (sameUser(target, ctx.sender)) return ctx.reply('ما تقدر تحوّل لنفسك.');
      const now = ctx.now();
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const left = (u.lastTransfer || 0) + ctx.cfg.economy.transferCooldownMs - now;
      if (left > 0) return cooldownReply(ctx, left);
      const res = ctx.economy.transfer(ctx.groupId, ctx.sender, target, amount);
      if (!res.ok) {
        if (res.reason === 'amount_too_small') {
          return ctx.reply(`أقل مبلغ للتحويل ${formatNumber(ctx.cfg.economy.minTransfer)} جولد.`);
        }
        return ctx.reply('رصيدك ما يكفي للتحويل.');
      }
      ctx.economy.setUser(ctx.groupId, ctx.sender, { lastTransfer: now });
      return ctx.reply(`حوّلت ${formatNumber(amount)} جولد لـ${mention(target)}.`);
    }
  },
  {
    id: 'top',
    name: 'ترتيب',
    aliases: ['متصدرين', 'المتصدرين', 'لوحه'],
    category: 'economy',
    description: 'أفضل 10 أعضاء في المجموعة',
    usage: '.ترتيب',
    groupOnly: true,
    async run(ctx) {
      const list = ctx.economy.leaderboard(ctx.groupId, 10);
      if (!list.length) return ctx.reply('ما فيه أحد في الترتيب بعد.');
      const medals = ['🥇', '🥈', '🥉'];
      const lines = list.map((e, i) => {
        const badge = medals[i] || `${i + 1}.`;
        return `${badge} ${mention(e.jid)} — ${formatNumber(e.xp)} نقطة (${formatNumber(e.gold)} جولد)`;
      });
      return ctx.reply(`*المتصدرين*\n${lines.join('\n')}`);
    }
  }
];

function parseAmount(ctx) {
  // أول رقم في الوسائط بعد الإشارة
  for (const token of ctx.args || []) {
    const n = parsePositiveInt(token);
    if (n) return n;
  }
  return null;
}
