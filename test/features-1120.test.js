/**
 * ملف: test/features-1120.test.js
 * اختبارات 1.12.0: الأوامر الجديدة (ألعاب، أدوات، إدارة مجموعات، ذكاء) + ربطها بالهاندلر:
 *   كره_الحظ/مناجم/تاروت، غائب/راجع/بومودورو/وحدات/مرادف/كلمات/تابع_قناه،
 *   قواعد/تحقق/مضاد/فك_الغزو/بطيء/امسح/كبير/توجيه/رد/ملاحظه/بلاغ/ملخص_يومي/تصويت،
 *   لخص_رابط/اقرا_صوره/لخص_ملف/برومبت/هاشتاق/صياغه/تصحيح.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildRegistry } from '../src/commands/index.js';
import {
  createMinesGame,
  revealMinesCell,
  renderMinesBoard,
  drawTarot,
  EIGHT_BALL_ANSWERS
} from '../src/plugins/extra-games.js';
import {
  convertUnits,
  localSynonyms,
  fetchLyrics,
  extraToolCommands
} from '../src/plugins/extra-tools.js';
import {
  buildCaptchaQuestion,
  isCaptchaAnswer,
  formatDailyDigest,
  extraAdminCommands
} from '../src/plugins/extra-admin.js';
import {
  htmlToText,
  buildHashtags,
  extractPdfText,
  fetchPageText,
  extraAiCommands
} from '../src/plugins/extra-ai.js';
import { ExtraStore } from '../src/data/extras.js';
import { MessageHandler, isMostlyCaps, isForwardedMessage } from '../src/handler.js';

function makeCtx(overrides = {}) {
  const sent = [];
  const updates = [];
  let settings = { rules: '', autoReplies: {}, notes: {}, slowmode: 0 };
  const ctx = {
    cfg: { prefixes: ['.'], botName: 'دزاري', timezone: 'Asia/Aden', limits: { maxMessageLength: 3500 } },
    jid: 'g1@g.us',
    groupId: 'g1@g.us',
    isGroup: true,
    isPrivate: false,
    sender: '967711111111@s.whatsapp.net',
    mentions: [],
    args: [],
    rest: '',
    isOwner: false,
    isAdmin: true,
    botIsAdmin: true,
    runtime: { gameState: new Map() },
    economy: { addPoints() {}, addXp() {}, addGold() {} },
    groups: {
      get: () => ({ ...settings }),
      update: (_jid, patch) => {
        updates.push(patch);
        settings = { ...settings, ...patch };
        return { ...settings };
      }
    },
    memberName: () => 'أحمد',
    memberKey: (j) => j,
    memberMention: (j) => ({ text: `@${String(j).split('@')[0]}`, jids: [j] }),
    now: () => Date.now(),
    reply: async (t) => sent.push(String(t)),
    panel: async (title, lines) => sent.push(`${title}\n${(lines || []).join('\n')}`),
    replyButtons: async (spec) => sent.push(spec.body || ''),
    panelList: async (title, lines) => sent.push(`${title}\n${(lines || []).join('\n')}`),
    ...overrides
  };
  return { ctx, sent, updates };
}

const findCmd = (id) => [...extraToolCommands, ...extraAdminCommands, ...extraAiCommands].find((c) => c.id === id);

test('1.12.0: كل الأوامر الجديدة مسجّلة بأسمائها وبالصلاحيات الصحيحة', () => {
  const reg = buildRegistry();
  const expected = {
    كره_الحظ: 'eightBall',
    مناجم: 'mines',
    تاروت: 'tarot',
    غائب: 'absent',
    راجع: 'back',
    بومودورو: 'pomodoro',
    وحدات: 'units',
    مرادف: 'synonym',
    كلمات: 'lyrics',
    تابع_قناه: 'followChannel',
    قواعد: 'rules',
    تحقق: 'captcha',
    مضاد: 'antiRaid',
    فك_الغزو: 'raidLift',
    بطيء: 'slowmode',
    امسح: 'purge',
    كبير: 'antiCaps',
    توجيه: 'antiForward',
    رد: 'autoReply',
    ملاحظه: 'notes',
    بلاغ: 'report',
    ملخص_يومي: 'dailyDigest',
    تصويت: 'poll',
    لخص_رابط: 'linkSummary',
    اقرا_صوره: 'readImage',
    لخص_ملف: 'fileSummary',
    برومبت: 'prompt',
    هاشتاق: 'hashtags',
    صياغه: 'rewrite',
    تصحيح: 'correct'
  };
  for (const [name, id] of Object.entries(expected)) {
    const hit = reg.findByName(name);
    assert.ok(hit, `أمر غير مسجّل: ${name}`);
    assert.equal(hit.id, id, `اسم ${name} يشير إلى ${hit.id}`);
    assert.ok(hit.description && hit.description.length > 0, `وصف ناقص: ${id}`);
  }
  for (const id of ['captcha', 'antiRaid', 'raidLift', 'slowmode', 'purge', 'antiCaps', 'antiForward', 'autoReply', 'notes', 'dailyDigest']) {
    const c = reg.findById(id);
    assert.equal(c.category, 'admin');
    assert.ok(c.groupOnly && c.adminOnly, `${id} لازم إدارة مجموعات`);
  }
  for (const id of ['rules', 'report', 'poll']) {
    const c = reg.findById(id);
    assert.ok(c.groupOnly && !c.adminOnly, `${id} متاح للأعضاء`);
  }
  assert.equal(reg.findById('eightBall').category, 'fun');
  assert.equal(reg.findById('absent').category, 'tools');
  assert.equal(reg.findById('linkSummary').category, 'ai');
});

test('1.12.0: .كره_الحظ و .تاروت و منطق .مناجم', async () => {
  const reg = buildRegistry();
  const { ctx, sent } = makeCtx({ rest: 'هل أنجح؟' });
  await reg.findById('eightBall').run(ctx);
  assert.ok(sent[0].includes('هل أنجح؟'));
  assert.ok(EIGHT_BALL_ANSWERS.some((a) => sent[0].includes(a)));

  const t = drawTarot(() => 0.1);
  assert.ok(t.card?.name && t.card?.meaning);

  let seed = 42;
  const rng = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const game = createMinesGame({ size: 5, mines: 4, rng });
  assert.equal(game.cells.length, 25);
  assert.equal(game.cells.filter((c) => c.mine).length, 4);
  assert.ok(renderMinesBoard(game).includes('⬜'));
  const safeIndex = game.cells.findIndex((c) => !c.mine);
  const res = revealMinesCell(game, Math.floor(safeIndex / 5), safeIndex % 5);
  assert.equal(res.ok, true);
  assert.equal(res.hitMine, false);
  assert.equal(game.opened, 1);
  const mineIndex = game.cells.findIndex((c) => c.mine);
  const boom = revealMinesCell(game, Math.floor(mineIndex / 5), mineIndex % 5);
  assert.equal(boom.hitMine, true);

  const { ctx: c2, sent: s2 } = makeCtx({ rest: '' });
  await reg.findById('mines').run(c2);
  assert.ok(s2[0].includes('افتح خانة'));
});

test('1.12.0: تحويل الوحدات والمرادفات', async () => {
  const kg = convertUnits(10, 'كجم', 'باوند');
  assert.equal(kg.ok, true);
  assert.ok(Math.abs(kg.value - 22.0462) < 0.01);
  const temp = convertUnits(100, 'ف', 'م');
  assert.ok(Math.abs(temp.value - 37.7778) < 0.01);
  const data = convertUnits(1, 'جيجا', 'ميجا');
  assert.equal(data.value, 1024);
  const bad = convertUnits(5, 'كجم', 'متر');
  assert.equal(bad.ok, false);

  assert.ok(localSynonyms('سعيد').includes('فرحان'));
  const { ctx, sent } = makeCtx({ rest: 'سعيد' });
  await findCmd('synonym').run(ctx);
  assert.ok(sent[0].includes('فرحان'));
});

test('1.12.0: .كلمات يجلب الكلمات من LRCLIB بلا مفاتيح', async () => {
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(String(url));
    return {
      ok: true,
      json: async () => [{ trackName: 'أغنية تجريبية', artistName: 'فنان', plainLyrics: 'كلمات الأغنية هنا' }]
    };
  };
  const res = await fetchLyrics('أغنية تجريبية', { fetchImpl: fakeFetch });
  assert.equal(res.ok, true);
  assert.ok(calls[0].startsWith('https://lrclib.net/api/search?q='));
  const { ctx, sent } = makeCtx({ rest: 'أغنية', fetchImpl: fakeFetch });
  await findCmd('lyrics').run(ctx);
  assert.ok(sent[0].includes('كلمات الأغنية هنا'));
});

test('1.12.0: مخزن الغياب .غائب / .راجع', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dazai-extra-'));
  try {
    const store = new ExtraStore({ dataDir: dir });
    store.setAbsent('967700000111@s.whatsapp.net', 'مسافر');
    assert.equal(store.getAbsent('967700000111@s.whatsapp.net')?.reason, 'مسافر');
    const hit = store.findAbsent(['967700000111@lid']);
    assert.equal(hit?.reason, 'مسافر');
    assert.equal(store.clearAbsent('967700000111@s.whatsapp.net'), true);
    assert.equal(store.getAbsent('967700000111@s.whatsapp.net'), null);
    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('1.12.0: كابتشا وملخص يومي وأوامر الإدارة', async () => {
  const q = buildCaptchaQuestion(() => 0.5);
  assert.equal(q.answer, q.a + q.b);
  assert.equal(isCaptchaAnswer('٧', 7), true);
  assert.equal(isCaptchaAnswer('abc', 7), false);
  assert.ok(formatDailyDigest({ dateKey: '2026-12-29', total: 5, top: [{ name: 'أحمد', count: 3 }] }).includes('أحمد'));

  {
    const { ctx, sent, updates } = makeCtx({ rest: 'ممنوع السبام' });
    await findCmd('rules').run(ctx);
    assert.equal(updates[0].rules, 'ممنوع السبام');
    assert.ok(sent[0].includes('تم حفظ'));
  }
  {
    const { ctx, sent } = makeCtx({ rest: 'ممنوع السبام', isAdmin: false });
    await findCmd('rules').run(ctx);
    assert.ok(sent[0].includes('للمشرفين فقط'));
  }
  {
    const { ctx, updates } = makeCtx({ rest: 'مرحبا | أهلاً وسهلاً' });
    await findCmd('autoReply').run(ctx);
    assert.deepEqual(updates[0].autoReplies, { مرحبا: 'أهلاً وسهلاً' });
  }
  {
    const { ctx, updates, sent } = makeCtx({ rest: 'السلام | قوانين السلام' });
    await findCmd('notes').run(ctx);
    assert.deepEqual(updates[0].notes, { السلام: 'قوانين السلام' });
    assert.ok(sent[0].includes('تم حفظ'));
  }
  {
    const sentMessages = [];
    const sock = { sendMessage: async (jid, body) => sentMessages.push({ jid, body }) };
    const { ctx } = makeCtx({ sock, rest: 'أفضل لون؟ | أزرق | أحمر' });
    await findCmd('poll').run(ctx);
    assert.equal(sentMessages.length, 1);
    assert.equal(sentMessages[0].body.poll.name, 'أفضل لون؟');
    assert.deepEqual(sentMessages[0].body.poll.values, ['أزرق', 'أحمر']);
    assert.equal(sentMessages[0].body.poll.selectableCount, 1);
  }
  {
    const metadata = {
      participants: [
        { id: 'admin1@s.whatsapp.net', admin: 'admin' },
        { id: 'u1@s.whatsapp.net' }
      ]
    };
    const { ctx, sent } = makeCtx({
      rest: 'رسالة مزعجة',
      metadata,
      quotedId: 'Q1',
      quotedParticipant: 'u1@s.whatsapp.net',
      quoted: { conversation: 'نص الرسالة' }
    });
    await findCmd('report').run(ctx);
    assert.ok(sent[0].includes('بلاغ'));
    assert.ok(sent[0].includes('رسالة مزعجة'));
  }
});

test('1.12.0: أدوات الذكاء — HTML وهاشتاقات ونص PDF ولخص رابط', async () => {
  assert.equal(htmlToText('<html><script>x()</script><body><h1>عنوان</h1><p>نص &amp; أكثر</p></body></html>').includes('عنوان'), true);
  assert.ok(buildHashtags('قهوة عربية').includes('#قهوة_عربية'));
  const pdfText = extractPdfText(Buffer.from('%PDF-1.4\n1 0 obj\nstream\nBT (Hello PDF text) Tj ET\nendstream\n', 'latin1'));
  assert.ok(pdfText.includes('Hello PDF text'));

  const longHtml = `<html><head><title>مقال تجريبي</title></head><body>${'هذا نص مقال طويل للاختبار. '.repeat(10)}</body></html>`;
  const fakeFetch = async () => ({ ok: true, headers: { get: () => 'text/html' }, text: async () => longHtml });
  const page = await fetchPageText('https://example.com/a', { fetchImpl: fakeFetch });
  assert.equal(page.ok, true);
  assert.equal(page.title, 'مقال تجريبي');

  const { ctx, sent } = makeCtx({
    rest: 'https://example.com/a',
    fetchImpl: fakeFetch,
    ai: { enabled: true, chat: async () => 'ملخص تجريبي' }
  });
  await findCmd('linkSummary').run(ctx);
  assert.ok(sent[0].includes('ملخص تجريبي'));

  const rewrite = makeCtx({ rest: 'نص قديم', ai: { enabled: true, chat: async () => 'نص جديد' } });
  await findCmd('rewrite').run(rewrite.ctx);
  assert.ok(rewrite.sent[0].includes('نص جديد'));

  const correct = makeCtx({ rest: 'نص خطأ', ai: { enabled: true, chat: async () => 'نص صحيح' } });
  await findCmd('correct').run(correct.ctx);
  assert.ok(correct.sent[0].includes('نص صحيح'));

  const h = makeCtx({ rest: 'قهوة عربية', ai: { enabled: false } });
  await findCmd('hashtags').run(h.ctx);
  assert.ok(h.sent[0].includes('#قهوة_عربية'));
});

test('1.12.0: كشف الكابس والتوجيه', () => {
  assert.equal(isMostlyCaps('HELLO THIS IS VERY LOUD'), true);
  assert.equal(isMostlyCaps('مرحبا كيف الحال'), false);
  assert.equal(isMostlyCaps('Hello World short'), false);
  assert.equal(isForwardedMessage({ extendedTextMessage: { text: 'x', contextInfo: { isForwarded: true } } }), true);
  assert.equal(isForwardedMessage({ conversation: 'x' }), false);
});

function makeHandler({ settings = {}, extra = null } = {}) {
  const GROUP = 'g1@g.us';
  const BOT = '967755555555@s.whatsapp.net';
  const SENDER = '967711111111@s.whatsapp.net';
  const NEW = '967722222222@s.whatsapp.net';
  const sent = [];
  const deletes = [];
  const kicks = [];
  const groupUpdates = [];
  let curSettings = {
    welcome: false,
    goodbye: false,
    antilink: false,
    revealDeleted: false,
    muted: [],
    captcha: false,
    antiRaid: false,
    slowmode: 0,
    antiCaps: false,
    antiForward: false,
    autoReplies: {},
    notes: {},
    dailyDigest: false,
    ...settings
  };
  const metadata = {
    subject: 'مجموعة الاختبار',
    participants: [
      { id: BOT, admin: 'admin' },
      { id: SENDER, admin: 'admin' },
      { id: NEW }
    ]
  };
  const sock = {
    user: { id: BOT },
    groupMetadata: async () => metadata,
    groupParticipantsUpdate: async (jid, list, action) => kicks.push({ jid, list, action }),
    groupSettingUpdate: async (jid, action) => groupUpdates.push({ jid, action }),
    sendMessage: async (jid, body) => {
      sent.push({ jid, kind: 'sendMessage', body });
      return { key: { id: 'S' } };
    }
  };
  const outbound = {
    sendText: async (jid, text, opts) => {
      sent.push({ jid, kind: 'text', text: String(text), opts });
      return { key: { id: 'T' } };
    },
    deleteMessage: async (jid, key) => deletes.push({ jid, key }),
    sendImage: async (jid, buffer, caption) => sent.push({ jid, kind: 'image', text: String(caption) }),
    typing: async () => {},
    send: async (jid, content) => sent.push({ jid, kind: 'raw', content })
  };
  const runtime = { stats: { messagesHandled: 0 }, chats: new Set(), groupCache: null };
  const services = {
    groups: {
      get: () => ({ ...curSettings }),
      update: (_jid, patch) => {
        curSettings = { ...curSettings, ...patch };
        return { ...curSettings };
      }
    },
    outbound,
    runtime,
    economy: { addMissionProgress() {} },
    registry: { findByName: () => null, resolveCommandText: () => null, findById: () => null, list: [] },
    limiters: { commands: { check: () => ({ allowed: true, retryAfterMs: 0 }) }, ai: { check: () => ({ allowed: true }) } },
    cooldowns: { remaining: () => 0, set() {} },
    ai: { enabled: false },
    images: {},
    access: null,
    extra,
    saveConfig() {}
  };
  const cfg = {
    prefixes: ['.'],
    botName: 'دزاري',
    timezone: 'Asia/Aden',
    owners: ['967778668253'],
    limits: { maxMessageLength: 3500, maxMediaBytes: 1024 * 1024, maxConcurrentTasks: 5 },
    groups: { defaults: {} },
    viewOnceAutoSave: false
  };
  const logger = { debug() {}, warn() {}, error() {}, info() {} };
  const handler = new MessageHandler({ sock, cfg, logger, services });
  return { handler, sent, deletes, kicks, groupUpdates, GROUP, BOT, SENDER, NEW, runtime };
}

test('1.12.0: الهاندلر — كابتشا الدخول والإجابة والطرد', async () => {
  const h = makeHandler({ settings: { captcha: true } });
  await h.handler.onParticipants({ id: h.GROUP, action: 'add', participants: [{ id: h.NEW, notify: 'سالم' }] });
  assert.ok(h.sent.some((s) => s.kind === 'text' && s.text.includes('أجب على السؤال')));
  const entry = h.handler.captcha.get(`${h.GROUP}:${h.NEW}`);
  assert.ok(entry, 'يجب أن يكون للعضو الجديد سؤال كابتشا معلّق');
  await h.handler.handleMessage({
    key: { remoteJid: h.GROUP, participant: h.NEW, id: 'C1', fromMe: false },
    message: { conversation: String(entry.answer) },
    pushName: 'سالم'
  });
  assert.equal(h.handler.captcha.has(`${h.GROUP}:${h.NEW}`), false);
  assert.ok(h.sent.some((s) => s.kind === 'text' && s.text.includes('تم التحقق')));

  await h.handler.onParticipants({ id: h.GROUP, action: 'add', participants: [{ id: h.NEW, notify: 'سالم' }] });
  for (let i = 0; i < 3; i += 1) {
    await h.handler.handleMessage({
      key: { remoteJid: h.GROUP, participant: h.NEW, id: `W${i}`, fromMe: false },
      message: { conversation: '0' }
    });
  }
  assert.ok(h.kicks.some((k) => k.action === 'remove' && k.list.includes(h.NEW)));
});

test('1.12.0: الهاندلر — غياب، بطيء، كابس، توجيه، رد تلقائي، ملخص يومي', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dazai-extra2-'));
  try {
    const extra = new ExtraStore({ dataDir: dir });
    const h = makeHandler({
      settings: { slowmode: 60, antiCaps: true, antiForward: true, autoReplies: { 'مرحبا': 'أهلاً وسهلاً' }, dailyDigest: true },
      extra
    });
    extra.setAbsent(h.SENDER, 'مسافر');

    await h.handler.handleMessage({
      key: { remoteJid: h.GROUP, participant: h.NEW, id: 'A1', fromMe: false },
      message: { extendedTextMessage: { text: 'كيف حالك', contextInfo: { mentionedJid: [h.SENDER] } } },
      pushName: 'سالم'
    });
    assert.ok(h.sent.some((s) => s.kind === 'text' && s.text?.includes('غائب حاليًا: مسافر')));

    await h.handler.handleMessage({
      key: { remoteJid: h.GROUP, participant: h.NEW, id: 'S1', fromMe: false },
      message: { conversation: 'سلام' }
    });
    await h.handler.handleMessage({
      key: { remoteJid: h.GROUP, participant: h.NEW, id: 'S2', fromMe: false },
      message: { conversation: 'سلام ثاني' }
    });
    assert.ok(h.deletes.some((d) => d.key.id === 'S2'));

    const h2 = makeHandler({ settings: { antiCaps: true } });
    await h2.handler.handleMessage({
      key: { remoteJid: h2.GROUP, participant: h2.NEW, id: 'CAP1', fromMe: false },
      message: { conversation: 'THIS IS ALL CAPS MESSAGE' }
    });
    assert.ok(h2.deletes.some((d) => d.key.id === 'CAP1'));

    const h3 = makeHandler({ settings: { antiForward: true } });
    await h3.handler.handleMessage({
      key: { remoteJid: h3.GROUP, participant: h3.NEW, id: 'FWD1', fromMe: false },
      message: { extendedTextMessage: { text: 'رسالة معاد توجيهها', contextInfo: { isForwarded: true } } }
    });
    assert.ok(h3.deletes.some((d) => d.key.id === 'FWD1'));

    const h4 = makeHandler({ settings: { autoReplies: { 'مرحبا': 'أهلاً وسهلاً' } } });
    await h4.handler.handleMessage({
      key: { remoteJid: h4.GROUP, participant: h4.NEW, id: 'AR1', fromMe: false },
      message: { conversation: 'مرحبا كيفك' }
    });
    assert.ok(h4.sent.some((s) => s.kind === 'text' && s.text === 'أهلاً وسهلاً'));

    const h5 = makeHandler({ settings: { dailyDigest: true } });
    await h5.handler.handleMessage({
      key: { remoteJid: h5.GROUP, participant: h5.NEW, id: 'D1', fromMe: false },
      message: { conversation: 'رسالة اولى' },
      pushName: 'سالم'
    });
    await h5.handler.handleMessage({
      key: { remoteJid: h5.GROUP, participant: h5.NEW, id: 'D2', fromMe: false },
      message: { conversation: 'رسالة ثانية' },
      pushName: 'سالم'
    });
    const sentCount = await h5.handler.runDailyDigests(Date.parse('2026-12-29T20:30:00Z'));
    assert.equal(sentCount, 1);
    const digest = h5.sent.find((s) => s.kind === 'text' && s.text.includes('الملخص اليومي'));
    assert.ok(digest && digest.text.includes('عدد الرسائل: 2'));
    extra.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('1.12.0: الهاندلر — مضاد الغزو يقفل ويطرد', async () => {
  const h = makeHandler({ settings: { antiRaid: true } });
  const people = Array.from({ length: 5 }, (_, i) => ({ id: `96770000000${i}@s.whatsapp.net`, notify: `ع${i}` }));
  await h.handler.onParticipants({ id: h.GROUP, action: 'add', participants: people });
  assert.ok(h.groupUpdates.some((g) => g.action === 'announcement'));
  assert.ok(h.kicks.some((k) => k.action === 'remove'));
  assert.ok(h.sent.some((s) => s.kind === 'text' && s.text.includes('غزو')));
});

test('1.12.0: أمر .امسح يحذف آخر الرسائل من الذاكرة', async () => {
  const recent = new Map();
  recent.set('g1@g.us', [
    { remoteJid: 'g1@g.us', id: 'M1', fromMe: false, participant: 'u1@s.whatsapp.net' },
    { remoteJid: 'g1@g.us', id: 'M2', fromMe: false, participant: 'u1@s.whatsapp.net' },
    { remoteJid: 'g1@g.us', id: 'M3', fromMe: false, participant: 'u1@s.whatsapp.net' }
  ]);
  const deleted = [];
  const { ctx, sent } = makeCtx({
    runtime: { recentMessages: recent, gameState: new Map() },
    key: { id: 'CMD' },
    args: ['2'],
    outbound: { deleteMessage: async (jid, key) => deleted.push(key.id) }
  });
  await findCmd('purge').run(ctx);
  assert.deepEqual(deleted, ['M3', 'M2']);
  assert.ok(sent[0].includes('2 من 2'));
});
