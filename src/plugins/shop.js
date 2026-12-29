/**
 * ملف: src/plugins/shop.js
 * الوظيفة: أوامر الاقتصاد الإضافية: اليومي، التعدين، الجواهر، المتجر، الشراء،
 *         البيع، استخدام الأغراض، والحقيبة. كلها بأزرار وقوائم تفاعلية.
 */

import { DIVIDER, kv, frame } from '../lib/frames.js';
import { formatNumber, parsePositiveInt, normalizeArabic } from '../lib/text.js';
import { formatDuration } from '../lib/ratelimit.js';
import { rollDaily, rollMine, rollMystery } from '../data/economy.js';
import { SHOP_ITEMS, findShopItem, listShopItems } from '../data/shop.js';

/** نص عملة الصنف */
const currencyLabel = (cur) => (cur === 'gems' ? 'جوهرة 💎' : 'جولد 🪙');

/** يبحث عن صنف من نص حر (مع دعم الأسماء العربية والمرادفات) */
function itemFromText(text) {
  const cleaned = String(text ?? '').trim();
  if (!cleaned) return null;
  const direct = findShopItem(cleaned, normalizeArabic);
  if (direct) return direct;
  const normalized = normalizeArabic(cleaned);
  const candidates = listShopItems()
    .flatMap((item) => [item.id, item.name, ...(item.names || [])].map((n) => ({ item, n: normalizeArabic(n) })))
    .sort((a, b) => b.n.length - a.n.length);
  for (const { item, n } of candidates) {
    if (n && normalized.includes(n)) return item;
  }
  return null;
}

/** يطبّق أثر «افتح صندوقًا غامضًا» ويرجع نتيجة الوصف */
function applyMystery(ctx) {
  const r = rollMystery();
  if (r.kind === 'gold') {
    ctx.economy.addGold(ctx.groupId, ctx.sender, r.gold);
    return `🪙 ربحت ${formatNumber(r.gold)} جولد`;
  }
  if (r.kind === 'gems') {
    ctx.economy.addGems(ctx.groupId, ctx.sender, r.gems);
    return `💎 ربحت ${formatNumber(r.gems)} جواهر`;
  }
  if (r.kind === 'xp') {
    ctx.economy.addXp(ctx.groupId, ctx.sender, r.xp);
    return `⭐ ربحت ${formatNumber(r.xp)} نقطة خبرة`;
  }
  return '📦 الصندوق فارغ هذه المرة، حظ أوفر في المرة القادمة!';
}

export const shopCommands = [
  {
    id: 'daily',
    name: 'يومي',
    aliases: ['daily', 'يوميه', 'يومية', 'يومياتي'],
    category: 'shop',
    description: 'جائزتك اليومية: جولد وخبرة وجواهر',
    usage: '.يومي',
    async run(ctx) {
      const now = ctx.now();
      const cooldown = ctx.cfg.economy.dailyCooldownMs || 86400000;
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const left = (u.lastDaily || 0) + cooldown - now;
      if (left > 0) {
        return ctx.panel('🎁 اليومي', ['استلمت جائزتك اليوم بالفعل.', `تبقى: ${formatDuration(left)}`], {
          buttons: [{ id: 'cmd:mine', text: '📋 تعدين' }]
        });
      }
      const r = rollDaily();
      ctx.economy.addGold(ctx.groupId, ctx.sender, r.gold);
      ctx.economy.addXp(ctx.groupId, ctx.sender, r.xp);
      ctx.economy.addGems(ctx.groupId, ctx.sender, r.gems);
      ctx.economy.setUser(ctx.groupId, ctx.sender, { lastDaily: now });
      // 1.11.0: تقدّم مهمة «خذ جائزتك اليومية»
      try {
        ctx.economy.addMissionProgress?.(ctx.groupId, ctx.sender, 'daily', 1, now);
      } catch {
        // تقدّم المهام تحسيني
      }
      return ctx.panel('🎁 الجائزة اليومية', [
        `🪙 جولد: +${formatNumber(r.gold)}`,
        `⭐ خبرة: +${formatNumber(r.xp)}`,
        `💎 جواهر: +${formatNumber(r.gems)}`,
        DIVIDER,
        `رصيدك: ${formatNumber(ctx.economy.getUser(ctx.groupId, ctx.sender).gold)} جولد و${formatNumber(ctx.economy.getUser(ctx.groupId, ctx.sender).gems)} جوهرة`
      ], {
        buttons: [
          { id: 'cmd:mine', text: '📋 تعدين' },
          { id: 'cmd:shop', text: '📋 المتجر' }
        ]
      });
    }
  },
  {
    id: 'mine',
    name: 'تعدين',
    aliases: ['mine', 'عدن', 'منجم'],
    category: 'shop',
    description: 'عدّن كل فترة لتحصل على جولد وجواهر',
    usage: '.تعدين',
    async run(ctx) {
      const now = ctx.now();
      const cooldown = ctx.cfg.economy.mineCooldownMs || 1800000;
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const left = (u.lastMine || 0) + cooldown - now;
      if (left > 0) {
        return ctx.panel('⛏️ التعدين', ['المنجم لم يستعد بعد.', `تبقى: ${formatDuration(left)}`]);
      }
      const r = rollMine();
      ctx.economy.addGold(ctx.groupId, ctx.sender, r.gold);
      if (r.gems) ctx.economy.addGems(ctx.groupId, ctx.sender, r.gems);
      ctx.economy.setUser(ctx.groupId, ctx.sender, { lastMine: now });
      return ctx.panel('⛏️ نتائج التعدين', [
        `🪙 جولد: +${formatNumber(r.gold)}`,
        `💎 جواهر: +${formatNumber(r.gems)}`
      ], {
        buttons: [
          { id: 'cmd:mine', text: '📋 عدّن مرة ثانية' },
          { id: 'cmd:shop', text: '📋 المتجر' }
        ]
      });
    }
  },
  {
    id: 'gems',
    name: 'جواهر',
    aliases: ['جواهري', 'الماس', 'ألماس', 'gems'],
    category: 'shop',
    description: 'عرض رصيدك من الجواهر وقيمتها',
    usage: '.جواهر',
    async run(ctx) {
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const value = ctx.cfg.economy.gemValue || 100;
      return ctx.panel('💎 الجواهر', [
        kv('رصيدك', `${formatNumber(u.gems || 0)} جوهرة`),
        kv('قيمة الجوهرة', `${formatNumber(value)} جولد`)
      ], {
        buttons: [
          { id: 'cmd:sell', text: '📋 بيع جواهر' },
          { id: 'cmd:shop', text: '📋 المتجر' }
        ]
      });
    }
  },
  {
    id: 'shop',
    name: 'متجر',
    aliases: ['المتجر', 'shop'],
    category: 'shop',
    description: 'عرض أصناف المتجر والأسعار (اضغط للشراء)',
    usage: '.متجر',
    async run(ctx) {
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const rows = listShopItems().map((item) => ({
        id: `shop:${item.id}`,
        title: `${item.icon} ${item.name}`,
        description: `${formatNumber(item.price)} ${currencyLabel(item.currency)} — ${item.description}`
      }));
      return ctx.panelList(
        '🛒 المتجر',
        [
          `رصيدك: ${formatNumber(u.gold)} جولد 🪙 و${formatNumber(u.gems)} جوهرة 💎`,
          'اضغط على صنف لشرائه'
        ],
        [{ title: 'الأصناف', rows }],
        { buttonText: 'الأصناف', listTitle: 'المتجر' }
      );
    }
  },
  {
    id: 'buy',
    name: 'شراء',
    aliases: ['اشتري', 'اشتر', 'buy'],
    category: 'shop',
    description: 'شراء صنف من المتجر',
    usage: '.شراء درع | .شراء قهوه',
    async run(ctx) {
      const item = itemFromText(ctx.rest);
      if (!item) {
        return ctx.reply(frame('🛒 شراء', ['ما لقيت هذا الصنف.', 'اكتب .متجر لعرض الأصناف']));
      }
      const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
      const now = ctx.now();
      if (item.id === 'shield' && (u.shieldUntil || 0) > now) {
        return ctx.panel('🛡️ درع الحماية', [`عندك حماية فعّالة، تبقى ${formatDuration(u.shieldUntil - now)}`]);
      }
      const balance = item.currency === 'gems' ? u.gems || 0 : u.gold || 0;
      if (balance < item.price) {
        return ctx.panel('❌ رصيد غير كافٍ', [
          `تحتاج ${formatNumber(item.price)} ${currencyLabel(item.currency)}`,
          `معك ${formatNumber(balance)} ${currencyLabel(item.currency)}`
        ], {
          buttons: [{ id: 'cmd:shop', text: '📋 المتجر' }]
        });
      }
      if (item.currency === 'gems') ctx.economy.addGems(ctx.groupId, ctx.sender, -item.price);
      else ctx.economy.addGold(ctx.groupId, ctx.sender, -item.price);

      if (item.id === 'shield') {
        ctx.economy.setUser(ctx.groupId, ctx.sender, { shieldUntil: now + (ctx.cfg.economy.shieldDurationMs || 86400000) });
        return ctx.panel('🛡️ تم الشراء', [
          `فعّلت ${item.icon} ${item.name} لمدة ${formatDuration(ctx.cfg.economy.shieldDurationMs || 86400000)}`
        ]);
      }
      if (item.id === 'mystery') {
        const result = applyMystery(ctx);
        return ctx.panel('🎁 فتح الصندوق', [result], {
          buttons: [{ id: 'cmd:shop', text: '📋 المتجر' }]
        });
      }
      ctx.economy.addItem(ctx.groupId, ctx.sender, item.id, 1);
      return ctx.panel('✅ تم الشراء', [
        `اشتريت ${item.icon} ${item.name}`,
        `استخدمه بالأمر: .استعمل ${item.name}`
      ], {
        buttons: [
          { id: 'cmd:inventory', text: '📋 حقيبتي' },
          { id: 'cmd:shop', text: '📋 المتجر' }
        ]
      });
    }
  },
  {
    id: 'sell',
    name: 'بيع',
    aliases: ['sell'],
    category: 'shop',
    description: 'بيع غرض من الحقيبة أو بيع جواهر مقابل جولد',
    usage: '.بيع قهوه 2 | .بيع جواهر 3',
    async run(ctx) {
      const rest = (ctx.rest || '').trim();
      if (!rest) return ctx.reply('اكتب ما تبي تبيعه: .بيع قهوه 2 أو .بيع جواهر 3');
      const normalized = normalizeArabic(rest);
      const qty = parsePositiveInt(ctx.args.find((a) => /^\d+$/.test(String(a)))) || 1;

      if (normalized.includes('جواهر') || normalized.includes('جوهر') || normalized.includes('الماس') || normalized.includes('ألماس')) {
        const u = ctx.economy.getUser(ctx.groupId, ctx.sender, { create: true });
        const have = u.gems || 0;
        if (have < qty) return ctx.panel('❌ بيع جواهر', [`معك ${formatNumber(have)} جوهرة فقط`]);
        const value = (ctx.cfg.economy.gemValue || 100) * qty;
        ctx.economy.addGems(ctx.groupId, ctx.sender, -qty);
        ctx.economy.addGold(ctx.groupId, ctx.sender, value);
        return ctx.panel('💎 تم بيع الجواهر', [`بعت ${formatNumber(qty)} جوهرة مقابل ${formatNumber(value)} جولد`]);
      }

      const item = itemFromText(rest);
      if (!item || item.kind !== 'item' || !item.sell) {
        return ctx.panel('❌ بيع', ['هذا الصنف لا يُباع. جرّب: .بيع قهوه 1']);
      }
      if (ctx.economy.countItem(ctx.groupId, ctx.sender, item.id) < qty) {
        return ctx.panel('❌ بيع', [`ما عندك ${formatNumber(qty)} من ${item.name} في الحقيبة`]);
      }
      const rate = typeof ctx.cfg.economy.sellRate === 'number' ? ctx.cfg.economy.sellRate : 0.5;
      const unit = Math.max(1, Math.floor(Number(item.sell || item.price * 0.5) * (rate / 0.5)));
      const total = unit * qty;
      ctx.economy.removeItem(ctx.groupId, ctx.sender, item.id, qty);
      ctx.economy.addGold(ctx.groupId, ctx.sender, total);
      return ctx.panel('💰 تم البيع', [`بعت ${formatNumber(qty)} × ${item.icon} ${item.name}`, `وحصلت ${formatNumber(total)} جولد`], {
        buttons: [{ id: 'cmd:shop', text: '📋 المتجر' }]
      });
    }
  },
  {
    id: 'useItem',
    name: 'استعمل',
    aliases: ['استخدام', 'استخدم', 'use'],
    category: 'shop',
    description: 'استخدام غرض من الحقيبة (مثل القهوة والشوكولاتة)',
    usage: '.استعمل قهوه',
    async run(ctx) {
      const item = itemFromText(ctx.rest);
      if (!item || item.kind !== 'item') {
        return ctx.reply('اكتب اسم غرض من حقيبتك: .استعمل قهوه');
      }
      if (ctx.economy.countItem(ctx.groupId, ctx.sender, item.id) < 1) {
        return ctx.panel('❌ استعمال', [`ما عندك ${item.name} في الحقيبة. اشترِه من .متجر`]);
      }
      ctx.economy.removeItem(ctx.groupId, ctx.sender, item.id, 1);
      const gain = item.effect?.xp ? item.effect.xp : 0;
      if (gain) ctx.economy.addXp(ctx.groupId, ctx.sender, gain);
      return ctx.panel(`${item.icon} استعملت ${item.name}`, gain ? [`حصلت على +${formatNumber(gain)} نقطة خبرة`] : ['تم الاستخدام'], {
        buttons: [{ id: 'cmd:profile', text: '📋 ملفي' }]
      });
    }
  },
  {
    id: 'inventory',
    name: 'حقيبه',
    aliases: ['حقيبة', 'حقيبتي', 'مخزون', 'مخزوني', 'inventory', 'bag'],
    category: 'shop',
    description: 'عرض أصناف حقيبتك',
    usage: '.حقيبه',
    async run(ctx) {
      const items = ctx.economy.listItems(ctx.groupId, ctx.sender);
      if (!items.length) {
        return ctx.panel('🎒 الحقيبة', ['الحقيبة فارغة. اشترِ من .متجر'], {
          buttons: [{ id: 'cmd:shop', text: '📋 المتجر' }]
        });
      }
      const lines = items.map(({ id, qty }) => {
        const item = SHOP_ITEMS[id];
        return `• ${item ? `${item.icon} ${item.name}` : id} × ${formatNumber(qty)}`;
      });
      return ctx.panel('🎒 الحقيبة', lines, {
        buttons: [{ id: 'cmd:shop', text: '📋 المتجر' }]
      });
    }
  }
];
