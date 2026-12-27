/**
 * ملف: src/data/economy.js
 * الوظيفة: منطق اقتصاد البوت لكل مجموعة: الجولد، الجواهر، الخبرة/المستوى،
 *         الحماية، التحذيرات، الحقيبة (المخزون)، التحويل، والترتيب.
 * التخزين: data/economy.json عبر AtomicJsonStore (كتابة ذرّية).
 */

import path from 'node:path';
import { AtomicJsonStore } from '../lib/store.js';
import { jidUser, normalizeDigits } from '../lib/text.js';

/** الحساب الافتراضي لأي عضو جديد */
export function defaultUser() {
  return {
    gold: 0,
    gems: 0,
    xp: 0,
    lastWork: 0,
    lastCrime: 0,
    lastSteal: 0,
    lastGift: 0,
    lastTransfer: 0,
    lastDaily: 0,
    lastMine: 0,
    shieldUntil: 0,
    warns: 0,
    warnsAt: 0,
    inventory: {},
    name: '',
    // 1.10.23: نقاط التفاعل وتقدّم أوامر الأعضاء الجديدة (تُخزَّن مع حساب العضو)
    points: 0,
    streak: 0,
    lastStreak: 0,
    bestStreak: 0,
    played: 0,
    wins: 0
  };
}

/** يحسب المستوى من نقاط الخبرة */
export function levelOf(xp, xpPerLevel = 500) {
  return 1 + Math.floor(Math.max(0, xp) / Math.max(1, xpPerLevel));
}

/** رقم صحيح عشوائي بين min و max (شامل الطرفين) بمولّد عشوائي قابل للاختبار */
function randInt(rng, min, max) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

/** نتيجة أمر «عمل»: جولد وخبرة */
export function rollWork(rng = Math.random) {
  return { gold: randInt(rng, 40, 420), xp: randInt(rng, 10, 45) };
}

/** نتيجة «هديه» العشوائية */
export function rollGift(rng = Math.random) {
  return { gold: randInt(rng, 60, 520), xp: randInt(rng, 15, 80) };
}

/** نتيجة «جريمه»: نجاح أو قبض وغرامة */
export function rollCrime(rng = Math.random) {
  const success = rng() < 0.45;
  if (success) {
    return { success: true, gold: randInt(rng, 80, 400), xp: randInt(rng, 25, 70) };
  }
  return { success: false, gold: randInt(rng, 40, 180), xp: 0 };
}

/** نتيجة «سرقه»: نسبة من جولد الهدف أو فشل مع تعويض */
export function rollSteal({ rng = Math.random, targetGold = 0 }) {
  const success = rng() < 0.5;
  if (!success) {
    return { success: false, amount: 0, compensation: randInt(rng, 20, 100) };
  }
  const max = Math.min(targetGold, Math.max(10, Math.floor(targetGold * 0.15)));
  const amount = max > 0 ? Math.min(max, randInt(rng, 10, Math.max(10, max))) : 0;
  return { success: true, amount, compensation: 0 };
}

/** نتيجة «يومي»: جولد وخبرة وجواهر */
export function rollDaily(rng = Math.random) {
  return {
    gold: randInt(rng, 300, 900),
    xp: randInt(rng, 30, 80),
    gems: randInt(rng, 0, 2)
  };
}

/** نتيجة «تعدين»: جولد وجواهر بنسبة أقل */
export function rollMine(rng = Math.random) {
  const gems = rng() < 0.35 ? randInt(rng, 1, 2) : 0;
  return { gold: randInt(rng, 20, 70), gems };
}

/** نتيجة فتح «الصندوق الغامض» */
export function rollMystery(rng = Math.random) {
  const roll = rng();
  if (roll < 0.45) return { kind: 'gold', gold: randInt(rng, 50, 380), gems: 0 };
  if (roll < 0.75) return { kind: 'gems', gold: 0, gems: randInt(rng, 1, 3) };
  if (roll < 0.88) return { kind: 'xp', gold: 0, gems: 0, xp: randInt(rng, 20, 60) };
  return { kind: 'empty', gold: 0, gems: 0 };
}

/** مخزن اقتصاد لكل مجموعة على حدة (مفتاح user = jid المستخدم الكامل) */
export class EconomyStore {
  constructor({ dataDir, config, now = () => Date.now() }) {
    this.config = config || {};
    this.now = now;
    this.store = new AtomicJsonStore(path.join(dataDir, 'economy.json'), { groups: {} });
  }

  /** يجلب بيانات المجموعة أو ينشئها */
  _group(groupId) {
    if (!this.store.data.groups[groupId]) {
      this.store.data.groups[groupId] = { users: {} };
      this.store.markDirty();
    }
    const g = this.store.data.groups[groupId];
    if (!g.users) g.users = {};
    return g;
  }

  /** يجلب حساب عضو (وينشئه عند الطلب) مع ترقية الحقول الناقصة */
  getUser(groupId, userId, { create = false } = {}) {
    const g = this._group(groupId);
    const saved = g.users[userId];
    if (!saved) {
      if (!create) {
        const fresh = defaultUser();
        return fresh;
      }
      g.users[userId] = defaultUser();
      this.store.markDirty();
      return g.users[userId];
    }
    const merged = { ...defaultUser(), ...saved };
    // نسخة مستقلة من الحقيبة حتى لا تتشارك مع الافتراضي
    merged.inventory = { ...(saved.inventory || {}) };
    g.users[userId] = merged;
    return g.users[userId];
  }

  /** يعلّم المخزن أن هناك تغييرًا يحتاج حفظًا */
  save() {
    this.store.markDirty();
  }

  /** يعدّل حقول حساب عضو */
  setUser(groupId, userId, patch) {
    const u = this.getUser(groupId, userId, { create: true });
    Object.assign(u, patch);
    this.store.markDirty();
    return u;
  }

  /** يضيف (أو يخصم) جولد */
  addGold(groupId, userId, delta) {
    const u = this.getUser(groupId, userId, { create: true });
    u.gold = Math.max(0, (u.gold || 0) + Math.trunc(delta));
    this.store.markDirty();
    return u.gold;
  }

  /** يضيف (أو يخصم) جواهر */
  addGems(groupId, userId, delta) {
    const u = this.getUser(groupId, userId, { create: true });
    u.gems = Math.max(0, (u.gems || 0) + Math.trunc(delta));
    this.store.markDirty();
    return u.gems;
  }

  /** يضيف نقاط خبرة */
  addXp(groupId, userId, delta) {
    const u = this.getUser(groupId, userId, { create: true });
    u.xp = Math.max(0, (u.xp || 0) + Math.trunc(delta));
    this.store.markDirty();
    return u.xp;
  }

  /** هل للعضو حساب محفوظ أصلًا؟ */
  hasUser(groupId, userId) {
    const g = this.store.data.groups?.[groupId];
    return Boolean(g?.users && g.users[userId]);
  }

  /** يضيف (أو يخصم) نقاط التفاعل الخاصة بأوامر الأعضاء */
  addPoints(groupId, userId, delta) {
    const u = this.getUser(groupId, userId, { create: true });
    u.points = Math.max(0, (u.points || 0) + Math.trunc(delta));
    this.store.markDirty();
    return u.points;
  }

  /** ترتيب الأعضاء حسب نقاط التفاعل (ثم الخبرة) */
  pointsLeaderboard(groupId, limit = 10) {
    const g = this._group(groupId);
    const list = Object.entries(g.users || {}).map(([jid, u]) => ({
      jid,
      points: u.points || 0,
      xp: u.xp || 0,
      wins: u.wins || 0,
      streak: u.streak || 0
    }));
    list.sort((a, b) => b.points - a.points || b.xp - a.xp);
    return list.slice(0, limit);
  }

  /** هل يملك حماية فعّالة الآن؟ */
  hasShield(groupId, userId) {
    const u = this.getUser(groupId, userId);
    return (u.shieldUntil || 0) > this.now();
  }

  /** يضيف صنفًا إلى حقيبة العضو */
  addItem(groupId, userId, itemId, qty = 1) {
    const u = this.getUser(groupId, userId, { create: true });
    const n = Math.max(0, Math.trunc(qty));
    if (!n) return u.inventory;
    u.inventory[itemId] = (u.inventory[itemId] || 0) + n;
    this.store.markDirty();
    return u.inventory;
  }

  /** عدد ما يملكه العضو من صنف */
  countItem(groupId, userId, itemId) {
    const u = this.getUser(groupId, userId);
    return u.inventory?.[itemId] || 0;
  }

  /** يخصم صنفًا من الحقيبة — يرجع false إن لم يكفِ العدد */
  removeItem(groupId, userId, itemId, qty = 1) {
    const u = this.getUser(groupId, userId, { create: true });
    const n = Math.max(0, Math.trunc(qty));
    const have = u.inventory[itemId] || 0;
    if (have < n) return false;
    const left = have - n;
    if (left <= 0) delete u.inventory[itemId];
    else u.inventory[itemId] = left;
    this.store.markDirty();
    return true;
  }

  /** قائمة أصناف الحقيبة مع الكميات */
  listItems(groupId, userId) {
    const u = this.getUser(groupId, userId);
    return Object.entries(u.inventory || {})
      .filter(([, n]) => n > 0)
      .map(([id, qty]) => ({ id, qty }));
  }

  /** تحويل جولد بين عضوين */
  transfer(groupId, fromUserId, toUserId, amount) {
    const min = this.config.minTransfer || 10;
    if (!Number.isInteger(amount) || amount < min) {
      return { ok: false, reason: 'amount_too_small' };
    }
    const from = this.getUser(groupId, fromUserId, { create: true });
    if ((from.gold || 0) < amount) return { ok: false, reason: 'not_enough_gold' };
    from.gold -= amount;
    const to = this.getUser(groupId, toUserId, { create: true });
    to.gold = (to.gold || 0) + amount;
    this.store.markDirty();
    return { ok: true };
  }

  /** ترتيب أفضل الأعضاء في المجموعة حسب الخبرة ثم الجولد */
  leaderboard(groupId, limit = 10) {
    const g = this._group(groupId);
    const list = Object.entries(g.users || {}).map(([jid, u]) => ({
      jid,
      gold: u.gold || 0,
      gems: u.gems || 0,
      xp: u.xp || 0,
      level: levelOf(u.xp || 0, this.config.xpPerLevel || 500)
    }));
    list.sort((a, b) => b.xp - a.xp || b.gold - a.gold);
    return list.slice(0, limit);
  }

  /** يزيد تحذيرًا لعضو (تنتهي التحذيرات بعد 7 أيام بلا تحذير جديد) */
  addWarn(groupId, userId, ttlMs = 7 * 24 * 3600 * 1000) {
    const now = this.now();
    const u = this.getUser(groupId, userId, { create: true });
    if (!u.warnsAt || now - u.warnsAt > ttlMs) {
      u.warns = 0;
    }
    u.warns = (u.warns || 0) + 1;
    u.warnsAt = now;
    this.store.markDirty();
    return u.warns;
  }

  /** يصفّر تحذيرات عضو */
  resetWarns(groupId, userId) {
    const u = this.getUser(groupId, userId, { create: true });
    u.warns = 0;
    u.warnsAt = 0;
    this.store.markDirty();
  }

  flush() {
    this.store.flush();
  }

  close() {
    this.store.close();
  }
}

/** يحوّل رمزًا نصيًا إلى مبلغ صحيح موجب أو null */
export function parseAmountToken(token) {
  const n = Number(normalizeDigits(String(token ?? '')).replace(/[^\d]/g, ''));
  return Number.isInteger(n) && n > 0 ? n : null;
}

export { jidUser };
