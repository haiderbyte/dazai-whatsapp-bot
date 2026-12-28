/**
 * ملف: test/member-plus.test.js
 * اختبارات 1.10.25: الأوامر المقترحة (ألعاب الأعضاء، الأدوات، الإدارة، التحميل):
 *   - تسجيل الأسماء بلا تعارض (حجره، تخمين، كويز، لوحه، دقه، هات، ترجمه، طقس،
 *     اذان، اخبار، معجم، مختصر، سعر، ذهب، انمي، تحذيرات، حذف_تحذير، قفل، فتح،
 *     يوتيوب، انستا، فيسبوك) وظهورها في الأقسام المناسبة.
 *   - تحدي السرعة .دقه ومنطق النقاط بحسب الزمن.
 *   - .هات اقتباس عربي مع نقاط.
 *   - تحميل فيسبوك: استخراج الوسائط والفشل برسالة عربية.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import {
  groupMemberCommands,
  groupAdminCommands,
  buildGroupCategoryText,
  buildFullMenu
} from '../src/plugins/general.js';
import { memberPlusCommands } from '../src/plugins/member-plus.js';
import { newSpeedChallenge, speedPoints, SPEED_LIMIT_MS } from '../src/data/games.js';
import { getGame, clearGame } from '../src/plugins/fun.js';
import { extractFacebookMedia, fetchFacebook, downloadCommands } from '../src/plugins/downloads.js';

function makeCtx(overrides = {}) {
  const sent = [];
  const points = [];
  const ctx = {
    cfg: { prefixes: ['.'], botName: 'دزاري', timezone: 'Asia/Aden' },
    jid: 'g1@g.us',
    groupId: 'g1@g.us',
    sender: '967711111111@s.whatsapp.net',
    mentions: [],
    args: [],
    rest: '',
    runtime: { gameState: new Map() },
    economy: { addPoints: (g, s, n) => points.push({ g, s, n }) },
    memberName: () => 'أحمد',
    memberKey: (j) => j,
    memberMention: (j) => ({ text: `@${String(j).split('@')[0]}`, jids: [j] }),
    now: () => Date.now(),
    reply: async (t) => sent.push(String(t)),
    panel: async (title, lines, opts) => sent.push(`${title}\n${(lines || []).join('\n')}`),
    replyButtons: async (spec) => sent.push(spec.body || ''),
    panelList: async (title, lines) => sent.push(`${title}\n${(lines || []).join('\n')}`),
    ...overrides
  };
  return { ctx, sent, points };
}

test('1.10.25: كل الأوامر المقترحة مسجّلة بأسمائها وتشير للأمر الصحيح', () => {
  const reg = buildRegistry();
  const expected = {
    حجره: 'rps',
    تخمين: 'guess',
    كويز: 'quiz',
    لوحه: 'pointstop',
    دقه: 'speed',
    هات: 'hat',
    ترجمه: 'translate',
    طقس: 'weather',
    اذان: 'prayer',
    اخبار: 'news',
    معجم: 'dict',
    مختصر: 'shorten',
    سعر: 'currency',
    ذهب: 'goldPrice',
    انمي: 'anime',
    تحذيرات: 'warns',
    حذف_تحذير: 'resetwarns',
    قفل: 'lock',
    فتح: 'unlock',
    يوتيوب: 'youtube',
    انستا: 'instagram',
    فيسبوك: 'facebook'
  };
  for (const [name, id] of Object.entries(expected)) {
    const hit = reg.findByName(name);
    assert.ok(hit, `أمر غير مسجّل: ${name}`);
    assert.equal(hit.id, id, `اسم ${name} يشير إلى ${hit.id}`);
  }
  // «لوحه» صارت لوحة نقاط التفاعل مو ترتيب الجولد
  assert.equal(reg.findByName('لوحه').id, 'pointstop');
  assert.equal(reg.findByName('ترتيب').id, 'top');
  // اسم أمر فيسبوك «.فيس» و«فيسبوك» مرادف
  assert.equal(reg.findByName('فيس').id, 'facebook');
  assert.equal(reg.findByName('فيسبوك').id, 'facebook');
});

test('1.10.25: الأقسام والصلاحيات صحيحة للأوامر الجديدة', () => {
  const reg = buildRegistry();
  const byId = (id) => reg.findById(id);
  assert.equal(byId('speed').category, 'member');
  assert.equal(byId('hat').category, 'member');
  assert.ok(!byId('speed').adminOnly && !byId('speed').ownerOnly);
  assert.ok(!byId('hat').adminOnly && !byId('hat').ownerOnly);
  for (const id of ['warns', 'resetwarns', 'lock', 'unlock']) {
    assert.equal(byId(id).category, 'admin');
    assert.ok(byId(id).adminOnly && byId(id).groupOnly, `${id} لازم إدارة`);
  }
  assert.equal(byId('facebook').category, 'tools');
  for (const cmd of memberPlusCommands) {
    assert.ok(cmd.description && cmd.description.length > 0);
    assert.ok(!cmd.adminOnly && !cmd.ownerOnly);
  }
});

test('1.10.25: الأوامر تظهر في قوائم الأعضاء والإدارة والقائمة الكاملة', () => {
  const reg = buildRegistry();
  const memberList = groupMemberCommands(reg);
  for (const id of ['speed', 'hat', 'pointstop', 'rps', 'guess', 'quiz']) {
    assert.ok(memberList.some((c) => c.id === id), `ناقص من أوامر الأعضاء: ${id}`);
  }
  const adminList = groupAdminCommands(reg);
  for (const id of ['warns', 'resetwarns', 'lock', 'unlock']) {
    assert.ok(adminList.some((c) => c.id === id), `ناقص من أوامر المشرفين: ${id}`);
  }
  const memberText = buildGroupCategoryText(reg, 'group_member', { prefix: '.' });
  assert.ok(memberText.includes('دقه'));
  assert.ok(memberText.includes('هات'));
  const full = buildFullMenu(reg, { isOwner: true, isGroup: true, isAdmin: true }).join('\n');
  for (const name of ['دقه', 'هات', 'فيس', 'معنى', 'قصير', 'عملات', 'ذهب', 'انمي', 'تحذيرات', 'قفل', 'فتح']) {
    assert.ok(full.includes(name), `ناقص من القائمة الكاملة: ${name}`);
  }
});

test('1.10.25: .دقه — سؤال سريع ثم .جواب يمنح نقاطًا بحسب السرعة', async () => {
  // منطق التوليد والنقاط
  const q = newSpeedChallenge(() => 0.9);
  assert.ok(/^\d+ [+×] \d+$/.test(q.text));
  assert.equal(Number.isInteger(q.answer), true);
  assert.equal(speedPoints(1000, SPEED_LIMIT_MS), 10);
  assert.equal(speedPoints(5000, SPEED_LIMIT_MS), 7);
  assert.equal(speedPoints(9000, SPEED_LIMIT_MS), 5);
  assert.equal(speedPoints(12000, SPEED_LIMIT_MS), 3);
  assert.equal(speedPoints(20000, SPEED_LIMIT_MS), 0);

  // تشغيل الأمر فعليًا
  let t = 1_700_000_000_000;
  const { ctx, sent, points } = makeCtx({ now: () => t });
  const speed = memberPlusCommands.find((c) => c.id === 'speed');
  await speed.run(ctx);
  assert.ok(sent.join(' ').includes('تحدي السرعة'));
  const st = getGame(ctx);
  assert.equal(st.kind, 'speed');

  // إجابة صحيحة بعد 4 ثوان = 7 نقاط
  t += 4000;
  const answer = reg_answer_cmd();
  await answer.run({ ...ctx, rest: String(st.answer), args: [String(st.answer)] });
  assert.equal(points.at(-1).n, 7);
  assert.equal(getGame(ctx), null);

  // إجابة صحيحة بعد انتهاء الوقت لا تعطي نقاطًا
  const second = makeCtx({ now: () => t });
  await speed.run(second.ctx);
  const st2 = getGame(second.ctx);
  t += 20000;
  await answer.run({ ...second.ctx, rest: String(st2.answer), args: [String(st2.answer)] });
  assert.equal(second.points.length, 0);
  clearGame(second.ctx);
});

function reg_answer_cmd() {
  const reg = buildRegistry();
  return reg.findById('answer');
}

test('1.10.25: .هات يجلب اقتباسًا عربيًا ويمنح نقاط تفاعل (مع بديل محلي)', async () => {
  const quoteCtx = (fetchImpl) =>
    makeCtx({
      fetchImpl,
      now: () => Date.now()
    });
  const okFetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/quote')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, data: { text: 'Keep going', author: 'Someone' } }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, data: { translatedText: u.toLowerCase().includes('keep') ? 'واصل التقدم' : 'شخص' } })
    };
  };
  const hat = memberPlusCommands.find((c) => c.id === 'hat');
  const a = quoteCtx(okFetch);
  await hat.run(a.ctx);
  const out = a.sent.join('\n');
  assert.ok(out.includes('هات'));
  assert.ok(out.includes('واصل التقدم'));
  assert.ok(a.points.length >= 1);

  // فشل الاتصال ← يرجع لدفتر دزاري المحلي (بلا خطأ)
  const failFetch = async () => {
    throw new Error('offline');
  };
  const b = quoteCtx(failFetch);
  await hat.run(b.ctx);
  assert.ok(b.sent.join('\n').includes('نقطة تفاعل'));
});

test('1.10.25: تحميل فيسبوك — استخراج الوسائط من ردود مختلفة', () => {
  const a = extractFacebookMedia({ data: [{ hd: 'https://video.xx.fbcdn.net/v/abc.mp4' }] });
  assert.equal(a.video, 'https://video.xx.fbcdn.net/v/abc.mp4');
  const b = extractFacebookMedia({ result: { title: 'مقطع', urls: ['https://scontent.xx.fbcdn.net/img.jpg'] } });
  assert.ok(b.images.includes('https://scontent.xx.fbcdn.net/img.jpg'));
  assert.equal(b.title, 'مقطع');
  assert.equal(extractFacebookMedia({ message: 'no media' }), null);
  assert.equal(extractFacebookMedia(null), null);
});

test('1.10.25: تحميل فيسبوك — يجرّب عدة مصادر ثم يفشل برسالة عربية', async () => {
  // أول مصدر يفشل، الثاني ينجح
  let calls = 0;
  const flakyFetch = async () => {
    calls += 1;
    if (calls === 1) return { ok: false, status: 503, json: async () => null };
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: [{ url: 'https://video.xx.fbcdn.net/v/ok.mp4' }] })
    };
  };
  const out = await fetchFacebook('https://www.facebook.com/watch/?v=123', { fetchImpl: flakyFetch, timeoutMs: 1000 });
  assert.equal(out.video, 'https://video.xx.fbcdn.net/v/ok.mp4');
  assert.equal(calls, 2);

  // كل المصادر تفشل ← رسالة خطأ عربية من الأمر
  const failFetch = async () => {
    throw new Error('offline');
  };
  const { ctx, sent } = makeCtx({ fetchImpl: failFetch, outbound: { typing: async () => {} } });
  const fb = downloadCommands.find((c) => c.id === 'facebook');
  await fb.run({ ...ctx, rest: 'https://fb.watch/abc123/' });
  const text = sent.join('\n');
  assert.ok(text.length > 0);
  assert.ok(/تعذّر|تعذر|ما /.test(text), `المتوقع رسالة عربية: ${text}`);
});
