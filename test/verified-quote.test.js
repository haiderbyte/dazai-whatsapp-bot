import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVerifiedQuote, verifiedThumbnail } from '../src/lib/verified-quote.js';

test('الاقتباس المزوّخ DAZAI VERIFIED يحتوي locationMessage وصورة مصغرة', () => {
  const q = buildVerifiedQuote(123);
  assert.equal(q.key.id, 'DAZAI-VERIFIED-123');
  assert.ok(q.message.locationMessage);
  assert.ok(q.message.locationMessage.name.includes('DAZAI VERIFIED'));
  assert.ok(verifiedThumbnail()?.length > 0);
  assert.ok(q.message.locationMessage.jpegThumbnail?.length > 0);
});
