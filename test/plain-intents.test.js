/**
 * ملف: test/plain-intents.test.js
 * اختبارات فهم الجمل العربية العادية بدون بادئة أمر، وتحليل التذكير.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import { matchPlainIntent } from '../src/lib/plain-intents.js';
import { parseReminderSpec } from '../src/plugins/tools.js';

test('جمل عربية بدون بادئة تُطابق الأمر الصحيح محليًا', () => {
  const reg = buildRegistry();
  assert.equal(matchPlainIntent('كم رصيدي', reg).command.id, 'gold');
  assert.equal(matchPlainIntent('وش فلوسي', reg).command.id, 'gold');
  assert.equal(matchPlainIntent('اعطني هدية', reg).command.id, 'gift');
  assert.equal(matchPlainIntent('عطيني هديه', reg).command.id, 'gift');
  assert.equal(matchPlainIntent('اشتغل', reg).command.id, 'work');
  assert.equal(matchPlainIntent('كم الساعة', reg).command.id, 'time');
  assert.equal(matchPlainIntent('ترجملي مرحبا', reg).command.id, 'translate');
  assert.equal(matchPlainIntent('ترجملي مرحبا', reg).rest, 'مرحبا');
  assert.equal(matchPlainIntent('لخص لي هذا النص', reg).command.id, 'summarize');
  assert.equal(matchPlainIntent('ابحث عن صنعاء', reg).command.id, 'wiki');
  assert.equal(matchPlainIntent('ابحث عن صنعاء', reg).rest, 'صنعاء');
  assert.equal(matchPlainIntent('ذكرني 10 دقائق اسبح', reg).command.id, 'remind');
  assert.equal(matchPlainIntent('سلام عليكم', reg), null);
  assert.equal(matchPlainIntent('كيف حالك اليوم', reg), null);
});

test('سرق فلان: يلتقط هدف عضو المجموعة من الاسم الظاهر', () => {
  const reg = buildRegistry();
  const metadata = {
    participants: [
      { id: '967700000001@s.whatsapp.net', notify: 'محمد' },
      { id: '967700000002@s.whatsapp.net', notify: 'فلان' }
    ]
  };
  const intent = matchPlainIntent('سرق فلان', reg, { metadata });
  assert.equal(intent.command.id, 'steal');
  assert.equal(intent.rest, 'فلان');
  assert.equal(intent.targetJid, '967700000002@s.whatsapp.net');
  assert.equal(matchPlainIntent('يا بوت كم رصيدي', reg).command.id, 'gold');
});

test('تحليل صيغ التذكير', () => {
  const now = 1_800_000_000_000;
  const a = parseReminderSpec('10 دقائق اسبح', now);
  assert.equal(a.delayMs, 600000);
  assert.equal(a.note, 'اسبح');
  const b = parseReminderSpec('ساعة راجع التقرير', now);
  assert.equal(b.delayMs, 3600000);
  assert.equal(b.note, 'راجع التقرير');
  const c = parseReminderSpec('2 يوم عند الطبيب', now);
  assert.equal(c.delayMs, 2 * 86400000);
  assert.equal(c.note, 'عند الطبيب');
  assert.equal(parseReminderSpec('شيء غير مفهوم', now), null);
  assert.equal(parseReminderSpec('', now), null);
});
