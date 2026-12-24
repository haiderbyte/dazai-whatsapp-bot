/**
 * حدّ معدل بنافذة زمنية منزلقة (sliding window) لكل مفتاح.
 * آمن ضد الذاكرة: ينظف المفاتيح القديمة دوريًا.
 */
export class SlidingWindowLimiter {
  constructor({ limit, windowMs, now = () => Date.now(), ttlMs = 10 * 60 * 1000, maxKeys = 5000 }) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
    this.ttlMs = ttlMs;
    this.maxKeys = maxKeys;
    this.buckets = new Map();
    this.lastSweep = 0;
  }

  _sweep(now) {
    if (now - this.lastSweep < 60_000 && this.buckets.size < this.maxKeys) return;
    this.lastSweep = now;
    for (const [k, arr] of this.buckets) {
      const fresh = arr.filter((t) => now - t < this.windowMs);
      if (fresh.length === 0) this.buckets.delete(k);
      else this.buckets.set(k, fresh);
    }
    while (this.buckets.size > this.maxKeys) {
      const first = this.buckets.keys().next().value;
      this.buckets.delete(first);
    }
  }

  check(key) {
    const now = this.now();
    this._sweep(now);
    const arr = (this.buckets.get(key) || []).filter((t) => now - t < this.windowMs);
    if (arr.length >= this.limit) {
      const retryAfterMs = Math.max(0, this.windowMs - (now - arr[0]));
      this.buckets.set(key, arr);
      return { allowed: false, retryAfterMs };
    }
    arr.push(now);
    this.buckets.set(key, arr);
    return { allowed: true, retryAfterMs: 0 };
  }

  reset(key) {
    this.buckets.delete(key);
  }
}

/** فترات تباطؤ بسيطة لكل مفتاح (cooldowns) */
export class Cooldowns {
  constructor(now = () => Date.now()) {
    this.now = now;
    this.map = new Map();
  }

  remaining(key) {
    const until = this.map.get(key) || 0;
    const left = until - this.now();
    if (left <= 0) {
      this.map.delete(key);
      return 0;
    }
    return left;
  }

  set(key, ms) {
    this.map.set(key, this.now() + ms);
  }

  clear(key) {
    this.map.delete(key);
  }
}

export function formatDuration(ms) {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h} س ${m} د`;
  if (m > 0) return `${m} د ${s} ث`;
  return `${s} ث`;
}
