/**
 * ملف: src/data/shop.js
 * الوظيفة: تعريف أصناف متجر البوت (الذهب/الجواهر) وأسماؤها ومرادفاتها.
 * الاقتصاد: العملة الأولى «جولد» والعملة الثانية «جواهر».
 */

/** أصناف المتجر: price بالعملة المحددة currency، sell سعر إعادة البيع */
export const SHOP_ITEMS = Object.freeze({
  shield: {
    id: 'shield',
    name: 'درع الحماية',
    icon: '🛡️',
    price: 500,
    currency: 'gold',
    sell: 0,
    kind: 'effect',
    description: 'يحميك من السرقة لمدة 24 ساعة',
    names: ['درع', 'درع الحمايه', 'درع الحماية', 'حمايه', 'حماية', 'shield']
  },
  coffee: {
    id: 'coffee',
    name: 'قهوة يمنية',
    icon: '☕',
    price: 120,
    currency: 'gold',
    sell: 60,
    kind: 'item',
    effect: { xp: 30 },
    description: '+30 نقطة خبرة عند الاستخدام',
    names: ['قهوه', 'قهوة', 'coffee']
  },
  chocolate: {
    id: 'chocolate',
    name: 'شوكولاتة',
    icon: '🍫',
    price: 70,
    currency: 'gold',
    sell: 35,
    kind: 'item',
    effect: { xp: 15 },
    description: '+15 نقطة خبرة عند الاستخدام',
    names: ['شوكولاته', 'شوكولاتة', 'chocolate']
  },
  mystery: {
    id: 'mystery',
    name: 'صندوق غامض',
    icon: '🎁',
    price: 200,
    currency: 'gold',
    sell: 0,
    kind: 'effect',
    description: 'يُفتح فورًا: جولد أو جواهر أو لا شيء',
    names: ['صندوق', 'صندوق غامض', 'mystery', 'box']
  }
});

/** تبحث عن صنف باسمه أو معرفه */
export function findShopItem(query, normalize) {
  const q = normalize ? normalize(query) : String(query ?? '').toLowerCase().trim();
  if (!q) return null;
  for (const item of Object.values(SHOP_ITEMS)) {
    if (normalize(item.id) === q) return item;
    if (normalize(item.name) === q) return item;
    if (item.names.some((n) => normalize(n) === q)) return item;
  }
  return null;
}

/** قائمة أصناف المتجر للعرض */
export function listShopItems() {
  return Object.values(SHOP_ITEMS);
}
