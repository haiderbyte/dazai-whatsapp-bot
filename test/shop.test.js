/**
 * ملف: test/shop.test.js
 * اختبارات المتجر والاقتصاد الإضافي: اليومي، التعدين، الجواهر، الحقيبة،
 *         قوائم التحكم بالوصول (السماح/الحظر)، ومخزن الملصقات.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EconomyStore, rollDaily, rollMine, rollMystery, defaultUser } from '../src/data/economy.js';
import { SHOP_ITEMS, findShopItem, listShopItems } from '../src/data/shop.js';
import { AccessStore, normalizeAccessEntry, entryMatches } from '../src/data/access.js';
import { StickerStore, stickerKey, MAX_STICKER_BYTES } from '../src/data/stickers.js';
import { normalizeArabic } from '../src/lib/text.js';

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('رولات اليومي والتعدين والصندوق ضمن الحدود', () => {
  const d = rollDaily(() => 0);
  assert.deepEqual(d, { gold: 300, xp: 30, gems: 0 });
  const m = rollMine(() => 0);
  assert.deepEqual(m, { gold: 20, gems: 1 });
  const empty = rollMystery(() => 0.95);
  assert.equal(empty.kind, 'empty');
  const gold = rollMystery(() => 0.1);
  assert.equal(gold.kind, 'gold');
});

test('المخزن: الجواهر والحقيبة والحقول الجديدة', () => {
  const dir = tmpDir('dz-shop-');
  const eco = new EconomyStore({ dataDir: dir, config: { minTransfer: 10, xpPerLevel: 500 } });
  const g = 'g@g.us';
  const u = 'u@s.whatsapp.net';
  assert.equal(defaultUser().gems, 0);
  assert.equal(defaultUser().lastDaily, 0);
  eco.addGems(g, u, 5);
  assert.equal(eco.getUser(g, u).gems, 5);
  eco.addGems(g, u, -2);
  assert.equal(eco.getUser(g, u).gems, 3);
  eco.addItem(g, u, 'coffee', 2);
  assert.equal(eco.countItem(g, u, 'coffee'), 2);
  assert.equal(eco.removeItem(g, u, 'coffee', 3), false);
  assert.equal(eco.removeItem(g, u, 'coffee', 1), true);
  assert.equal(eco.countItem(g, u, 'coffee'), 1);
  assert.deepEqual(eco.listItems(g, u), [{ id: 'coffee', qty: 1 }]);
  eco.close();
  const again = new EconomyStore({ dataDir: dir, config: { minTransfer: 10, xpPerLevel: 500 } });
  assert.equal(again.getUser(g, u).gems, 3);
  assert.equal(again.countItem(g, u, 'coffee'), 1);
  again.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('البحث عن أصناف المتجر بالاسم أو المعرف', () => {
  assert.equal(listShopItems().length, Object.keys(SHOP_ITEMS).length);
  assert.equal(findShopItem('درع', normalizeArabic).id, 'shield');
  assert.equal(findShopItem('coffee', normalizeArabic).id, 'coffee');
  assert.equal(findShopItem('صندوق غامض', normalizeArabic).id, 'mystery');
  assert.equal(findShopItem('غير موجود', normalizeArabic), null);
});

test('قوائم السماح والحظر: التطبيع والمطابقة والقرار', () => {
  assert.equal(normalizeAccessEntry('+967 778 668 253'), '967778668253');
  assert.equal(normalizeAccessEntry('12345@g.us'), '12345@g.us');
  assert.equal(normalizeAccessEntry('abc'), null);
  assert.equal(entryMatches('967778668253', { sender: '967778668253@s.whatsapp.net' }), true);
  assert.equal(entryMatches('12345@g.us', { jid: '12345@g.us' }), true);

  const dir = tmpDir('dz-access-');
  const access = new AccessStore({ dataDir: dir });
  const userA = '967711111111@s.whatsapp.net';
  const userB = '967722222222@s.whatsapp.net';

  assert.equal(access.get().ownerOnlyGroupAdmin, true);
  assert.equal(access.isAllowed({ jid: userA, sender: userA }), true);

  assert.equal(access.addBlacklist('967711111111').ok, true);
  assert.equal(access.isAllowed({ jid: userA, sender: userA }), false);
  assert.equal(access.isAllowed({ jid: userB, sender: userB }), true);
  assert.equal(access.isAllowed({ jid: userA, sender: userA, isOwner: true }), true);

  access.setOption('whitelistEnabled', true);
  assert.equal(access.isAllowed({ jid: userB, sender: userB }), false);
  access.addWhitelist('967722222222');
  assert.equal(access.isAllowed({ jid: userB, sender: userB }), true);
  access.addWhitelist('967711111111');
  assert.equal(access.get().blacklist.length, 0);

  access.setOption('ownerOnlyGroupAdmin', false);
  assert.equal(access.get().ownerOnlyGroupAdmin, false);
  assert.equal(access.removeWhitelist('967722222222').ok, true);
  assert.equal(access.removeBlacklist('لا يوجد').ok, false);
  access.close();

  const reloaded = new AccessStore({ dataDir: dir });
  assert.equal(reloaded.get().whitelistEnabled, true);
  assert.equal(reloaded.get().ownerOnlyGroupAdmin, false);
  reloaded.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('مخزن الملصقات: حفظ وجلب وقائمة وحذف وحدود', () => {
  const dir = tmpDir('dz-stickers-');
  const store = new StickerStore({ dataDir: dir });
  const buf = Buffer.alloc(120, 1);
  const res = store.save('ضحكة كبيرة', buf, { savedBy: 'u@s.whatsapp.net' });
  assert.equal(res.ok, true);
  assert.equal(res.key, stickerKey('ضحكة كبيرة'));
  assert.equal(store.get('ضحكة كبيرة').buffer.length, 120);
  assert.equal(store.list().length, 1);
  assert.equal(store.save('', buf).ok, false);
  assert.equal(store.save('كبير', Buffer.alloc(MAX_STICKER_BYTES + 1)).ok, false);
  assert.equal(store.remove('ضحكة كبيرة'), true);
  assert.equal(store.get('ضحكة كبيرة'), null);
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
