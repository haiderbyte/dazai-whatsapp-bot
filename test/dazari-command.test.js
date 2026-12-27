/**
 * ملف: test/dazari-command.test.js
 * اختبارات أمر «.دزاري» (1.10.22): نسخة من «.ذكاء» بنفس مسار الذكاء لكن برد
 *         نص عادي بلا أزرار وبشخصية دازاي، مع بقاء «.ذكاء» كما هو.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import { aiCommands } from '../src/plugins/ai.js';

const PERSONA =
  'أنت تُجسّد شخصية دازاي من سلسلة «Bungo Stray Dogs» بأسلوب ساخر، هادئ، وذكي. أجب على جميع الأسئلة بلباقة وحسّ فكاهي، مع إشارات خفيفة للطابع الغامض والمتقلب الذي يميز الشخصية، دون تقليد جملها حرفيًا أو الخوض في الشغب أو الانتحار. حافظ دائمًا على إيقاع طبيعي وواثق، واستخدم نبرة لاذعة خفيفة بدل التنظير المباشر. اجعل إجاباتك مختصرة قدر الإمكان، ما لم يطلب المستخدم شرحًا مفصلًا. لا تتجاوز حدود السلامة، ولا تدّعِ معرفتك بالأعمال غير الموجودة.';

function makeCtx() {
  const calls = { chat: [], panels: [], replies: [] };
  const ctx = {
    cfg: { prefixes: ['.'], botName: 'دزاري', ai: { historyTurns: 4 }, limits: { maxMessageLength: 3500 }, personality: '' },
    ai: { enabled: true, chat: async (m) => { calls.chat.push(m); return 'رد تجريبي'; } },
    aiLimiter: { check: () => ({ allowed: true }) },
    historyKey: 'chat:1',
    runtime: { aiHistory: new Map() },
    sender: 'u1',
    jid: 'j1@s.whatsapp.net',
    rest: 'كيف حالك؟',
    outbound: { typing: async () => {} },
    panel: async (title, lines, opts) => { calls.panels.push({ title, lines, opts }); },
    reply: async (t) => { calls.replies.push(t); },
    logger: { warn() {} }
  };
  return { ctx, calls };
}

test('.دزاري مسجّل في السجل وبوصف عربي مستقل', () => {
  const reg = buildRegistry();
  const dazari = reg.findByName('دزاري');
  assert.ok(dazari);
  assert.equal(dazari.id, 'dazari');
  assert.equal(dazari.category, 'ai');
  assert.ok(dazari.description.length > 0);
  assert.equal(reg.findByName('ذكاء').id, 'ask');
});

test('.دزاري: شخصية دازاي حرفيًا ورد نص عادي بلا أزرار', async () => {
  const cmd = aiCommands.find((c) => c.id === 'dazari');
  const { ctx, calls } = makeCtx();
  await cmd.run(ctx);
  assert.equal(calls.chat[0][0].content, PERSONA);
  assert.equal(calls.chat[0][1].content, 'كيف حالك؟');
  assert.equal(calls.panels.length, 0);
  assert.equal(calls.replies[0], 'رد تجريبي');
});

test('.ذكاء باقٍ كما هو: تعليمات البوت وأزرار المتابعة', async () => {
  const ask = aiCommands.find((c) => c.id === 'ask');
  const { ctx, calls } = makeCtx();
  await ask.run(ctx);
  assert.notEqual(calls.chat[0][0].content, PERSONA);
  assert.equal(calls.panels.length, 1);
  assert.deepEqual(calls.panels[0].opts.buttons.map((b) => b.id), ['ai:summarize', 'ai:translate', 'ai:voice', 'ai:again']);
});
