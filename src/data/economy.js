import path from 'node:path';
import { AtomicJsonStore } from '../lib/store.js';
import { jidUser, normalizeDigits } from '../lib/text.js';

export function defaultUser() {
  return {
    gold: 0,
    xp: 0,
    lastWork: 0,
    lastCrime: 0,
    lastSteal: 0,
    lastGift: 0,
    lastTransfer: 0,
    shieldUntil: 0,
    warns: 0,
    warnsAt: 0,
    name: ''
  };
}

export function levelOf(xp, xpPerLevel = 500) {
  return 1 + Math.floor(Math.max(0, xp) / Math.max(1, xpPerLevel));
}

function randInt(rng, min, max) {
  return Math.floor(rng() * (max - min + 1)) + min;
}

export function rollWork(rng = Math.random) {
  return { gold: randInt(rng, 40, 420), xp: randInt(rng, 10, 45) };
}

export function rollGift(rng = Math.random) {
  return { gold: randInt(rng, 60, 520), xp: randInt(rng, 15, 80) };
}

export function rollCrime(rng = Math.random) {
  const success = rng() < 0.45;
  if (success) {
    return { success: true, gold: randInt(rng, 80, 400), xp: randInt(rng, 25, 70) };
  }
  return { success: false, gold: randInt(rng, 40, 180), xp: 0 };
}

export function rollSteal({ rng = Math.random, targetGold = 0 }) {
  const success = rng() < 0.5;
  if (!success) {
    return { success: false, amount: 0, compensation: randInt(rng, 20, 100) };
  }
  const max = Math.min(targetGold, Math.max(10, Math.floor(targetGold * 0.15)));
  const amount = max > 0 ? Math.min(max, randInt(rng, 10, Math.max(10, max))) : 0;
  return { success: true, amount, compensation: 0 };
}

/** مخزن اقتصاد لكل مجموعة على حدة (مفتاح user = jid المستخدم الكامل) */
export class EconomyStore {
  constructor({ dataDir, config, now = () => Date.now() }) {
    this.config = config;
    this.now = now;
    this.store = new AtomicJsonStore(path.join(dataDir, 'economy.json'), { groups: {} });
  }

  _group(groupId) {
    if (!this.store.data.groups[groupId]) {
      this.store.data.groups[groupId] = { users: {} };
      this.store.markDirty();
    }
    const g = this.store.data.groups[groupId];
    if (!g.users) g.users = {};
    return g;
  }

  getUser(groupId, userId, { create = false } = {}) {
    const g = this._group(groupId);
    if (!g.users[userId]) {
      if (!create) return { ...defaultUser() };
      g.users[userId] = defaultUser();
      this.store.markDirty();
    } else {
      // ترقية الحقول الناقصة
      g.users[userId] = { ...defaultUser(), ...g.users[userId] };
    }
    return g.users[userId];
  }

  save() {
    this.store.markDirty();
  }

  setUser(groupId, userId, patch) {
    const u = this.getUser(groupId, userId, { create: true });
    Object.assign(u, patch);
    this.store.markDirty();
    return u;
  }

  addGold(groupId, userId, delta) {
    const u = this.getUser(groupId, userId, { create: true });
    u.gold = Math.max(0, (u.gold || 0) + Math.trunc(delta));
    this.store.markDirty();
    return u.gold;
  }

  addXp(groupId, userId, delta) {
    const u = this.getUser(groupId, userId, { create: true });
    u.xp = Math.max(0, (u.xp || 0) + Math.trunc(delta));
    this.store.markDirty();
    return u.xp;
  }

  hasShield(groupId, userId) {
    const u = this.getUser(groupId, userId);
    return (u.shieldUntil || 0) > this.now();
  }

  /** يفسد جزءًا من المعاملة لصالح خزنة النظام (يُحتسب من الجائزة) */
  transfer(groupId, fromUserId, toUserId, amount) {
    const min = this.config.minTransfer;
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

  leaderboard(groupId, limit = 10) {
    const g = this._group(groupId);
    const list = Object.entries(g.users || {}).map(([jid, u]) => ({
      jid,
      gold: u.gold || 0,
      xp: u.xp || 0,
      level: levelOf(u.xp || 0, this.config.xpPerLevel)
    }));
    list.sort((a, b) => b.xp - a.xp || b.gold - a.gold);
    return list.slice(0, limit);
  }

  /** يُستخدم عند رد البوت برسالة تحذير/كيك */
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

export function parseAmountToken(token) {
  const n = Number(normalizeDigits(String(token ?? '')).replace(/[^\d]/g, ''));
  return Number.isInteger(n) && n > 0 ? n : null;
}

export { jidUser };
