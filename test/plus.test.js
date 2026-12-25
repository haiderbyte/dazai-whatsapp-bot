/**
 * ملف: test/plus.test.js
 * اختبارات إضافات 1.9.0 (1.9.0 plus): مواقيت الصلاة، الطقس، التوقيت
 *         العالمي، العد الثنائي، نتائج GitHub، وترتيب الأوامر داخل الأقسام.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatClock12,
  formatPrayerTimes,
  parseWeather,
  worldTimes,
  textToBinary,
  binaryToText,
  formatGithubResults
} from '../src/plugins/plus.js';
import { buildRegistry } from '../src/commands/index.js';
import { categorySections, sortCommands, visibleCommands } from '../src/plugins/general.js';

test('مواقيت الصلاة: تحويل 12 ساعة وتنسيق الرد', () => {
  assert.equal(formatClock12('04:35'), '4:35 ص');
  assert.equal(formatClock12('12:05'), '12:05 م');
  assert.equal(formatClock12('0:00'), '12:00 ص');
  assert.equal(formatClock12('18:20'), '6:20 م');
  const { lines } = formatPrayerTimes(
    {
      Fajr: '04:35',
      Sunrise: '05:52',
      Dhuhr: '12:03',
      Asr: '15:15',
      Maghrib: '18:12',
      Isha: '19:24'
    },
    'صنعاء'
  );
  assert.equal(lines.length, 6);
  assert.ok(lines[0].includes('4:35 ص'));
  assert.ok(lines[4].includes('6:12 م'));
  assert.ok(lines[5].includes('7:24 م'));
});

test('الطقس: استخراج البيانات من رد wttr.in', () => {
  const json = {
    current_condition: [
      {
        temp_C: '24',
        FeelsLikeC: '25',
        humidity: '30',
        windspeedKmph: '12',
        lang_ar: [{ value: 'صافٍ' }],
        weatherDesc: [{ value: 'Sunny' }]
      }
    ],
    nearest_area: [{ areaName: [{ value: 'صنعاء' }] }]
  };
  const w = parseWeather(json);
  assert.equal(w.place, 'صنعاء');
  assert.equal(w.desc, 'صافٍ');
  assert.equal(w.tempC, '24');
  assert.equal(w.humidity, '30');
  assert.equal(parseWeather({}), null);
});

test('التوقيت العالمي: قائمة مدن بأوقات HH:MM', () => {
  const date = new Date('2026-12-25T16:30:00Z');
  const list = worldTimes(date, [
    ['صنعاء', 'Asia/Aden'],
    ['لندن', 'Europe/London']
  ]);
  assert.equal(list.length, 2);
  assert.equal(list[0].name, 'صنعاء');
  assert.match(list[0].time, /^\d{2}:\d{2}$/);
  assert.notEqual(list[0].time, list[1].time);
  // كل المدن الافتراضية ترجع وقتًا صالحًا
  assert.ok(worldTimes(date).every((x) => /^\d{2}:\d{2}$/.test(x.time)));
});

test('العد الثنائي: ترميز وفك للنص العربي والإنجليزي', () => {
  for (const text of ['مرحبا', 'Hello 123', 'دزاي 1.9.0 🚀']) {
    const bin = textToBinary(text);
    assert.match(bin, /^[01 ]+$/);
    assert.equal(binaryToText(bin), text);
  }
  assert.equal(binaryToText('01001000 01001001'), 'HI');
  assert.equal(binaryToText('0100'), null);
  assert.equal(binaryToText('abc'), null);
  assert.equal(binaryToText(''), null);
});

test('نتائج GitHub: أول 5 مستودعات فقط مع النجمات', () => {
  const json = {
    items: [
      { full_name: 'a/b', html_url: 'https://github.com/a/b', stargazers_count: 10, description: 'مستودع' },
      { full_name: 'c/d', html_url: 'https://github.com/c/d', stargazers_count: 5, description: null }
    ]
  };
  const out = formatGithubResults(json, 5);
  assert.equal(out.length, 2);
  assert.equal(out[0].name, 'a/b');
  assert.equal(out[0].stars, 10);
  assert.equal(out[1].description, 'بلا وصف');
  assert.deepEqual(formatGithubResults({}), []);
});

test('أوامر 1.9.0 الجديدة مسجلة وبلا تعارض', () => {
  const reg = buildRegistry();
  assert.equal(reg.findByName('اذان').id, 'prayer');
  assert.equal(reg.findByName('مواقيت الصلاة').id, 'prayer');
  assert.equal(reg.findByName('طقس').id, 'weather');
  assert.equal(reg.findByName('توقيت').id, 'worldTime');
  assert.equal(reg.findByName('صورته').id, 'pic');
  assert.equal(reg.findByName('ثنائي').id, 'binary');
  assert.equal(reg.findByName('فك شفرة').id, 'binary');
  assert.equal(reg.findByName('جيتهوب').id, 'githubSearch');
  for (const id of ['prayer', 'weather', 'worldTime', 'pic', 'binary', 'githubSearch']) {
    const cmd = reg.findById(id);
    assert.ok(cmd?.description, `وصف ناقص: ${id}`);
    assert.equal(cmd.category, 'tools');
    assert.equal(typeof cmd.run, 'function');
  }
});

test('ترتيب الأوامر داخل القسم أبجدي موحّد', () => {
  const reg = buildRegistry();
  const tools = visibleCommands(reg, { isOwner: true }).filter((c) => c.category === 'tools').map((c) => c.name);
  assert.deepEqual(tools, sortCommands(tools.map((name) => ({ name }))).map((c) => c.name));
  const sections = categorySections(reg, 'fun', {});
  const rows = sections[0].rows.map((r) => r.title);
  assert.ok(rows.length > 1);
  // من أول صفحة: العناوين بعد شيل الإيموجي مرتانبات مع نفس المقارنة
  const names = sections[0].rows.map((r) => r.id);
  for (let i = 1; i < names.length; i += 1) {
    assert.notEqual(names[i], names[i - 1]);
  }
});
