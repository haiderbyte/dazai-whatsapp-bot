/**
 * ملف: src/data/economy.js
 * الوظيفة: منطق اقتصاد البوت لكل مجموعة: الجولد، الجواهر، الخبرة/المستوى،
 *         الحماية، التحذيرات، الحقيبة (المخزون)، التحويل، والترتيب.
 * التخزين: data/economy.json عبر AtomicJsonStore (كتابة ذرّية).
 */

import path from 'node:path';
import { AtomicJsonStore } from '../lib/store.js';
import { jidUser, normalizeDigits } from '../lib/text.js';
import {
  ALL_MISSIONS,
  DAILY_MISSIONS,
  WEEKLY_MISSIONS,
  findMission,
  MISSION_POINTS_PER_LEVEL,
  MISSION_LEVEL_BONUS,
  STREAK_MILESTONES,
  STREAK_MAX_BONUS_PERCENT,
  DAILY_COMPLETE_BONUS_BASE,
  DAILY_COMPLETE_BONUS_PER_STREAK
} from './missions.js';

/** إزاحة توقيت عدن عن UTC (3 ساعات) لحساب يوم وأسبوع المهام */
const ADEN_OFFSET_MS = 3 * 3600 * 1000;

/** مفتاح اليوم YYYY-MM-DD بتوقيت عدن (مصدر واحد لتصفير المهام اليومية) */
export function adenDayKey(ms) {
  return new Date(Number(ms) + ADEN_OFFSET_MS).toISOString().slice(0, 10);
}

/** مفتاح الأسبوع: تاريخ يوم الاثنين (YYYY-MM-DD) بتوقيت عدن */
export function adenWeekKey(ms) {
  const local = new Date(Number(ms) + ADEN_OFFSET_MS);
  const diff = (local.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - diff));
  return monday.toISOString().slice(0, 10);
}

/** رقم يوم من مفتاح YYYY-MM-DD (لمقارنة الفروق بين الأيام) */
export function adenDayNumber(dayKey) {
  const t = Date.parse(`${String(dayKey || '').slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(t) ? Math.floor(t / 86400000) : NaN;
}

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
    wins: 0,
    // 1.11.0: نظام المهام والمستويات والستريك ومتجر النقاط
    totalPoints: 0,
    missionLevel: 1,
    pointsMultiplierUntil: 0,
    vipUntil: 0,
    title: '',
    color: '',
    colorName: '',
    titleTokens: 0,
    streakFreeze: 0,
    missionStreak: 0,
    missionStreakLast: '',
    missionStreakMilestone: 0,
    bestMissionStreak: 0,
    owned: {},
    missions: { day: '', week: '', daily: {}, weekly: {}, dailyBonusDay: '' }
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

  /**
   * يضيف (أو يخصم) نقاط التفاعل الخاصة بأوامر الأعضاء.
   * 1.11.0: النقاط المكتسبة تتضاعف مع «مضاعف نقاط ×2» وتُحسب في المستوى
   *         (كل 300 نقطة إجمالية = مستوى + مكافأة 100 نقطة) وتتقدّم في مهمة «اجمع نقاطًا».
   */
  addPoints(groupId, userId, delta) {
    const u = this.getUser(groupId, userId, { create: true });
    const d = Math.trunc(Number(delta) || 0);
    if (d > 0) {
      this._creditPoints(u, d, { now: this.now(), countMissions: true });
    } else {
      u.points = Math.max(0, (u.points || 0) + d);
      this.store.markDirty();
    }
    return u.points;
  }

  /**
   * يضيف نقاطًا لعضو مع تطبيق المضاعف والترقية والمهام — دالة داخلية.
   * countMissions=false تُستخدم عند منح مكافأة مهمة حتى لا تحسب نقطة المكافأة في مهمة النقاط.
   */
  _creditPoints(u, delta, { now = this.now(), countMissions = true, applyMultiplier = true } = {}) {
    const base = Math.trunc(Number(delta) || 0);
    if (base <= 0) return { gained: 0, base: 0, multiplierApplied: false, levelUps: 0, levelBonus: 0 };
    const multiplierActive = applyMultiplier && (u.pointsMultiplierUntil || 0) > now;
    const gained = multiplierActive ? base * 2 : base;
    u.points = (u.points || 0) + gained;
    u.totalPoints = (u.totalPoints || 0) + gained;
    if (!u.missionLevel) u.missionLevel = 1;
    let levelUps = 0;
    let levelBonus = 0;
    let level = 1 + Math.floor(u.totalPoints / MISSION_POINTS_PER_LEVEL);
    while (level > u.missionLevel) {
      u.missionLevel += 1;
      levelUps += 1;
      levelBonus += MISSION_LEVEL_BONUS;
      u.points += MISSION_LEVEL_BONUS;
      u.totalPoints += MISSION_LEVEL_BONUS;
      level = 1 + Math.floor(u.totalPoints / MISSION_POINTS_PER_LEVEL);
    }
    if (countMissions) {
      const m = this._missionsState(u, now);
      this._bumpMissions(m, 'points', gained);
    }
    this.store.markDirty();
    return { gained, base, multiplierApplied: multiplierActive, levelUps, levelBonus };
  }

  /** يضمن وجود كائن المهام ويصفّر اليوم/الأسبوع عند تغيّرهما */
  _missionsState(u, now) {
    if (!u.missions || typeof u.missions !== 'object') u.missions = {};
    const m = u.missions;
    if (!m.daily || typeof m.daily !== 'object') m.daily = {};
    if (!m.weekly || typeof m.weekly !== 'object') m.weekly = {};
    if (typeof m.dailyBonusDay !== 'string') m.dailyBonusDay = '';
    const day = adenDayKey(now);
    const week = adenWeekKey(now);
    let reset = false;
    if (m.day !== day) {
      m.day = day;
      m.daily = {};
      reset = true;
    }
    if (m.week !== week) {
      m.week = week;
      m.weekly = {};
      reset = true;
    }
    if (reset) this.store.markDirty();
    return m;
  }

  /** يرجع مدخل مهمة داخل اليوم/الأسبوع (وينشئه عند الحاجة) */
  _missionEntry(bucket, missionId) {
    if (!bucket[missionId] || typeof bucket[missionId] !== 'object') {
      bucket[missionId] = { progress: 0, claimed: false };
    }
    return bucket[missionId];
  }

  /** يزيد تقدّم كل المهام المطابقة لمقياس معيّن (يومية وأسبوعية) */
  _bumpMissions(m, metric, amount) {
    const n = Math.max(0, Math.trunc(Number(amount) || 0));
    if (!n) return;
    for (const mission of ALL_MISSIONS) {
      if (mission.metric !== metric) continue;
      const bucket = mission.scope === 'weekly' ? m.weekly : m.daily;
      const entry = this._missionEntry(bucket, mission.id);
      if (metric === 'streak') entry.progress = Math.max(entry.progress || 0, n);
      else entry.progress = Math.min(mission.target, (entry.progress || 0) + n);
    }
  }

  /** يسجّل نشاطًا للعضو في مهام اليوم والأسبوع (رسالة/أمر/لعبة/نقاط/شراء...) */
  addMissionProgress(groupId, userId, metric, amount = 1, now = this.now()) {
    if (!metric) return null;
    const u = this.getUser(groupId, userId, { create: true });
    const m = this._missionsState(u, now);
    this._bumpMissions(m, metric, amount);
    this.store.markDirty();
    return m;
  }

  /**
   * يحدّث ستريك المهام اليومي: يوم جديد متتالٍ = +1، مع تجميد يستهلك واحدًا
   * عند الانقطاع، ومكافآت عند بلوغ 3/7/14/30 يومًا. يرجع تفاصيل التحديث.
   */
  touchMissionStreak(groupId, userId, now = this.now()) {
    const u = this.getUser(groupId, userId, { create: true });
    const m = this._missionsState(u, now);
    const day = adenDayKey(now);
    const prev = u.missionStreakLast || '';
    let changed = false;
    let milestoneBonus = 0;
    let usedFreeze = false;
    if (prev !== day) {
      const prevStreak = Number(u.missionStreak || 0);
      let next;
      if (!prev) {
        next = 1;
      } else {
        const gap = adenDayNumber(day) - adenDayNumber(prev);
        if (gap === 1) next = prevStreak + 1;
        else if (gap > 1 && (u.streakFreeze || 0) > 0) {
          u.streakFreeze = (u.streakFreeze || 0) - 1;
          usedFreeze = true;
          next = Math.max(1, prevStreak);
        } else {
          next = 1;
        }
      }
      if (next <= 1) u.missionStreakMilestone = 0;
      u.missionStreak = next;
      u.missionStreakLast = day;
      changed = true;
      const bonus = STREAK_MILESTONES[next] || 0;
      if (bonus && next > (u.missionStreakMilestone || 0)) {
        u.missionStreakMilestone = next;
        milestoneBonus = bonus;
        this._creditPoints(u, bonus, { now, countMissions: false });
      }
    }
    const streak = Math.max(1, Number(u.missionStreak || 1));
    if (streak > (u.bestMissionStreak || 0)) u.bestMissionStreak = streak;
    this._bumpMissions(m, 'streak', streak);
    this.store.markDirty();
    return {
      streak,
      best: u.bestMissionStreak || streak,
      changed,
      milestoneBonus,
      usedFreeze,
      freezeLeft: u.streakFreeze || 0
    };
  }

  /** لوحة مهام عضو لنطاق daily أو weekly مع التقدّم وحالة الاستلام */
  getMissionBoard(groupId, userId, scope = 'daily', now = this.now()) {
    const u = this.getUser(groupId, userId, { create: true });
    const m = this._missionsState(u, now);
    const source = scope === 'weekly' ? WEEKLY_MISSIONS : DAILY_MISSIONS;
    const missions = source.map((mission) => {
      const bucket = mission.scope === 'weekly' ? m.weekly : m.daily;
      const entry = this._missionEntry(bucket, mission.id);
      const progress = Math.min(mission.target, entry.progress || 0);
      return {
        ...mission,
        progress,
        claimed: Boolean(entry.claimed),
        ready: !entry.claimed && (entry.progress || 0) >= mission.target
      };
    });
    return {
      user: u,
      scope: scope === 'weekly' ? 'weekly' : 'daily',
      day: m.day,
      week: m.week,
      missions,
      doneCount: missions.filter((x) => x.claimed).length,
      readyCount: missions.filter((x) => x.ready).length,
      allClaimed: missions.every((x) => x.claimed)
    };
  }

  /** يستلم مكافأة مهمة مكتملة (مع مكافأة الستريك للمهام اليومية ومكافأة إكمال اليوم) */
  claimMission(groupId, userId, missionId, now = this.now()) {
    const mission = findMission(missionId);
    if (!mission) return { ok: false, reason: 'not_found' };
    const u = this.getUser(groupId, userId, { create: true });
    const m = this._missionsState(u, now);
    const bucket = mission.scope === 'weekly' ? m.weekly : m.daily;
    const entry = this._missionEntry(bucket, mission.id);
    if (entry.claimed) return { ok: false, reason: 'already', mission };
    if ((entry.progress || 0) < mission.target) {
      return { ok: false, reason: 'not_done', mission, progress: entry.progress || 0 };
    }
    entry.claimed = true;
    let baseReward = mission.reward;
    let streakBonus = 0;
    if (mission.scope === 'daily') {
      const streak = Math.max(1, Number(u.missionStreak || 1));
      streakBonus = Math.max(1, Math.ceil((mission.reward * Math.min(streak, STREAK_MAX_BONUS_PERCENT)) / 100));
      baseReward += streakBonus;
    }
    const first = this._creditPoints(u, baseReward, { now, countMissions: false });
    let gained = first.gained;
    let levelUps = first.levelUps;
    let levelBonus = first.levelBonus;
    let completionBonus = 0;
    if (mission.scope === 'daily') {
      const allDone = DAILY_MISSIONS.every((x) => this._missionEntry(m.daily, x.id).claimed);
      if (allDone && m.dailyBonusDay !== m.day) {
        m.dailyBonusDay = m.day;
        completionBonus = DAILY_COMPLETE_BONUS_BASE +
          Math.min(STREAK_MAX_BONUS_PERCENT, Math.max(1, Number(u.missionStreak || 1))) * DAILY_COMPLETE_BONUS_PER_STREAK;
        const second = this._creditPoints(u, completionBonus, { now, countMissions: false });
        gained += second.gained;
        levelUps += second.levelUps;
        levelBonus += second.levelBonus;
      }
    }
    this.store.markDirty();
    return {
      ok: true,
      mission,
      reward: baseReward,
      baseReward: mission.reward,
      streakBonus,
      completionBonus,
      gained,
      multiplierApplied: first.multiplierApplied || false,
      levelUps,
      levelBonus,
      level: u.missionLevel || 1,
      points: u.points || 0,
      totalPoints: u.totalPoints || 0
    };
  }

  /** يستلم كل المهام الجاهزة في نطاق واحد (يومي أو أسبوعي) */
  claimAllMissions(groupId, userId, scope = 'daily', now = this.now()) {
    const source = scope === 'weekly' ? WEEKLY_MISSIONS : DAILY_MISSIONS;
    const claimedIds = [];
    let totalGained = 0;
    let totalReward = 0;
    let totalStreakBonus = 0;
    let completionBonus = 0;
    let levelUps = 0;
    let levelBonus = 0;
    let multiplierApplied = false;
    for (const mission of source) {
      const res = this.claimMission(groupId, userId, mission.id, now);
      if (!res.ok) continue;
      claimedIds.push(mission.id);
      totalGained += res.gained || 0;
      totalReward += res.reward || 0;
      totalStreakBonus += res.streakBonus || 0;
      completionBonus += res.completionBonus || 0;
      levelUps += res.levelUps || 0;
      levelBonus += res.levelBonus || 0;
      if (res.multiplierApplied) multiplierApplied = true;
    }
    const u = this.getUser(groupId, userId);
    return {
      ok: claimedIds.length > 0,
      claimedIds,
      count: claimedIds.length,
      totalGained,
      totalReward,
      totalStreakBonus,
      completionBonus,
      levelUps,
      levelBonus,
      multiplierApplied,
      level: u.missionLevel || 1,
      points: u.points || 0
    };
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
