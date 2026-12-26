/**
 * ملف: src/data/access.js
 * الوظيفة: قوائم التحكم بالوصول (المسموإون/المجفورون) وإعدادات الحماية،
 *         تُخزَّن في data/access.json. يتحكم بها المالك فقط:
 *         - blacklist: أرقام أو جهات (أعضاء/مجموعات) لا يستجيب لها البوت.
 *         - whitelist: عند تفعيل «قائمة السماح» لا يستخدم البوت إلا المالك والمسموحون.
 *         - ownerOnlyGroupAdmin: أوامر إدارة المجموعة للمالك فقط (الافتراضي: نعم).
 *         - imagesOwnerOnly: عرض الصور المحفوظة للمالك فقط (الافتراضي: للجميع).
 */

import path from 'node:path';
import { AtomicJsonStore } from '../lib/store.js';
import { jidUser } from '../lib/text.js';
import { canonicalPhone } from '../lib/permissions.js';

/**
 * يوحّد صيغة أي جهة: رقم هاتف بأرقام لاتينية دولية (967...) أو معرّف JID كامل.
 * أي صيغة عند القراءة (+967… / 00967… / أرقام عربية) تتحول هنا إلى 967… فقط.
 */
export function normalizeAccessEntry(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  if (raw.includes('@')) return raw;
  const digits = canonicalPhone(raw);
  if (digits.length < 6 || digits.length > 16) return null;
  return digits;
}

/** هل العضو أو الجهة موجود في القائمة؟ يقارن الأرقام للهواتف والمعرّف الكامل للجهات */
export function entryMatches(entry, { jid, sender } = {}) {
  const e = String(entry ?? '').trim();
  if (!e) return false;
  const targets = [jid, sender].filter(Boolean);
  for (const t of targets) {
    const tj = String(t);
    if (e === tj) return true;
    if (e.includes('@')) {
      if (jidUser(e) === jidUser(tj)) return true;
    } else {
      const user = canonicalPhone(jidUser(tj) || tj);
      if (user && canonicalPhone(e) === user) return true;
    }
  }
  return false;
}

/** مخزن الوصول: قوائم وإعدادات مع حفظ ذرّي */
export class AccessStore {
  constructor({ dataDir }) {
    this.store = new AtomicJsonStore(path.join(dataDir, 'access.json'), {
      whitelist: [],
      blacklist: [],
      muted: [],
      whitelistEnabled: false,
      ownerOnlyGroupAdmin: true,
      muteGroups: false,
      imagesOwnerOnly: false
    });
    const d = this.store.data;
    if (!Array.isArray(d.whitelist)) d.whitelist = [];
    if (!Array.isArray(d.blacklist)) d.blacklist = [];
    if (!Array.isArray(d.muted)) d.muted = [];
    d.whitelistEnabled = Boolean(d.whitelistEnabled);
    d.ownerOnlyGroupAdmin = d.ownerOnlyGroupAdmin !== false;
    d.muteGroups = Boolean(d.muteGroups);
    d.imagesOwnerOnly = Boolean(d.imagesOwnerOnly);
  }

  /** الإعدادات الحالية (نسخة) */
  get() {
    const d = this.store.data;
    return {
      whitelist: [...d.whitelist],
      blacklist: [...d.blacklist],
      muted: [...d.muted],
      whitelistEnabled: d.whitelistEnabled,
      ownerOnlyGroupAdmin: d.ownerOnlyGroupAdmin,
      muteGroups: d.muteGroups,
      imagesOwnerOnly: d.imagesOwnerOnly
    };
  }

  /** يضيف جهة إلى قائمة السماح ويزيلها من الحظر */
  addWhitelist(entry) {
    const e = normalizeAccessEntry(entry);
    if (!e) return { ok: false, error: 'رقم أو جهة غير صالحة' };
    const d = this.store.data;
    if (!d.whitelist.includes(e)) d.whitelist.push(e);
    d.blacklist = d.blacklist.filter((x) => x !== e);
    this.store.markDirty();
    return { ok: true, entry: e };
  }

  /** يزيل جهة من قائمة السماح */
  removeWhitelist(entry) {
    const e = normalizeAccessEntry(entry);
    if (!e) return { ok: false, error: 'رقم أو جهة غير صالحة' };
    const d = this.store.data;
    const before = d.whitelist.length;
    d.whitelist = d.whitelist.filter((x) => x !== e);
    this.store.markDirty();
    return { ok: d.whitelist.length < before, entry: e };
  }

  /** يضيف جهة إلى قائمة الحظر ويزيلها من السماح */
  addBlacklist(entry) {
    const e = normalizeAccessEntry(entry);
    if (!e) return { ok: false, error: 'رقم أو جهة غير صالحة' };
    const d = this.store.data;
    if (!d.blacklist.includes(e)) d.blacklist.push(e);
    d.whitelist = d.whitelist.filter((x) => x !== e);
    this.store.markDirty();
    return { ok: true, entry: e };
  }

  /** يزيل جهة من قائمة الحظر */
  removeBlacklist(entry) {
    const e = normalizeAccessEntry(entry);
    if (!e) return { ok: false, error: 'رقم أو جهة غير صالحة' };
    const d = this.store.data;
    const before = d.blacklist.length;
    d.blacklist = d.blacklist.filter((x) => x !== e);
    this.store.markDirty();
    return { ok: d.blacklist.length < before, entry: e };
  }

  /** يضيف جهة إلى قائمة الكتم (يتجاهلها البوت بلا رد) */
  addMuted(entry) {
    const e = normalizeAccessEntry(entry);
    if (!e) return { ok: false, error: 'رقم أو جهة غير صالحة' };
    const d = this.store.data;
    if (!d.muted.includes(e)) d.muted.push(e);
    this.store.markDirty();
    return { ok: true, entry: e };
  }

  /** يزيل جهة من قائمة الكتم */
  removeMuted(entry) {
    const e = normalizeAccessEntry(entry);
    if (!e) return { ok: false, error: 'رقم أو جهة غير صالحة' };
    const d = this.store.data;
    const before = d.muted.length;
    d.muted = d.muted.filter((x) => x !== e);
    this.store.markDirty();
    return { ok: d.muted.length < before, entry: e };
  }

  /** هل العضو/الجهة مكتوم؟ */
  isMuted({ jid, sender } = {}) {
    return this.store.data.muted.some((e) => entryMatches(e, { jid, sender }));
  }

  /** هل العضو/الجهة محظور؟ */
  isBlacklisted({ jid, sender } = {}) {
    return this.store.data.blacklist.some((e) => entryMatches(e, { jid, sender }));
  }

  /** هل العضو/الجهة مسموح صراحةً؟ */
  isWhitelisted({ jid, sender } = {}) {
    return this.store.data.whitelist.some((e) => entryMatches(e, { jid, sender }));
  }

  /**
   * هل يُسمح لهذا المرسل باستخدام البوت؟
   * المالك دائمًا مسموح. المجموعة يُرفض دائميًا. عضيفية قائمة السماح
   * يُطلب أن يكون اللرسإ أو اللحادة في القائمة.
   */
  isAllowed({ jid, sender, isOwner = false } = {}) {
    if (isOwner) return true;
    if (this.isBlacklisted({ jid, sender })) return false;
    if (this.store.data.whitelistEnabled) {
      return this.isWhitelisted({ jid, sender });
    }
    return true;
  }

  /** تبديل إعداد: قائمة السماح أو تحكم المجموعات للمالك فقط */
  setOption(key, value) {
    const d = this.store.data;
    if (key === 'whitelistEnabled') {
      d.whitelistEnabled = Boolean(value);
      this.store.markDirty();
      return { ok: true, key, value: d.whitelistEnabled };
    }
    if (key === 'ownerOnlyGroupAdmin') {
      d.ownerOnlyGroupAdmin = Boolean(value);
      this.store.markDirty();
      return { ok: true, key, value: d.ownerOnlyGroupAdmin };
    }
    if (key === 'muteGroups') {
      d.muteGroups = Boolean(value);
      this.store.markDirty();
      return { ok: true, key, value: d.muteGroups };
    }
    if (key === 'imagesOwnerOnly') {
      d.imagesOwnerOnly = Boolean(value);
      this.store.markDirty();
      return { ok: true, key, value: d.imagesOwnerOnly };
    }
    return { ok: false, error: 'إعداد غير معروف' };
  }

  flush() {
    this.store.flush();
  }

  close() {
    this.store.close();
  }
}
