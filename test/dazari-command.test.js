/**
 * ملف: test/dazari-command.test.js
 * اختبارات أمر «.دزاري» (1.10.22): نسخة من «.ذكاء» بنفس مسار الذكاء لكن برد
 *         نص عادي بلا أزرار/قوائم وبشخصية دازاي، مع بقاء «.ذكاء» كما هو.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import { aiCommands } from '../src/plugins/ai.js';

const PERSONA =
  'أنت تُجسّد شخصية دازاي من سلسلة «Bungo Stray Dogs» بأسلوب ساخر، هادئ، وذكي. أجب على جميع الأسئلة بلباقة وحسّ فكاهي، مع إشارات خفيفة للطابع الغامض والمتقلب الذي يميز الشخصية، دون تقليد جملها حرفيًا أو الخوض في الشغب أو الانتحار. حافظ دائمًا على إيقاع طبيعي وواثق، واستخدم نبرة لاذعة خفيفة بدل التنظير المباشر. اجعل إجاباتك مختصرة قدر الإمكان، ما لم يطلب المستخدم شرحًا مفصلًا. لا تتجاوز حدود السلامة، ولا تدّعِ معرفتك بالأعمال غير الموجودة.';

function makeCtx(overrides = {}) {
  const calls = { chat: [], panels: [], replies: [], typing: 0 };
  const ctx = {
    cfg: {
      prefixes: ['.'],
      botName: 'دزاري',
      ai: { historyTurns: 4 },
      limits: { maxMessageLength: 3500 },
      personality: ''
    },
    ai: {
      enabled: true,
      chat: async (messages) => {
        calls.chat.push(messages);
        return 'رد تجريبي';
      }
    },
    aiLimiter: { check: () => ({ allowed: true }) },
    historyKey: 'chat:1',
    runtime: { aiHistory: new Map() },
    sender: 'u1',
    jid: 'j1@s.whatsapp.net',
    rest: 'كيف حالك؟',
    outbound: { typing: async () => { calls.typing += 1; } },
    panel: async (title, lines, opts) => { calls.panels.push({ title, lines, opts }); },
    reply: async (text) => { calls.replies.push(text); },
    logger: { warn() {} },
    ...overrides
  };
  return { ctx, calls };
}

test('أمر .دزاري مسجّل في السجل وفي القائمة بوصف عربي مستقل و.ذكاء باقٍ', () => {
  const reg = buildRegistry();
  const dazari = reg.findByName('دزاري');
  assert.ok(dazari, 'أمر دزاري غير مسجّل');
  assert.equal(dazari.id, 'dazari');
  assert.equal(dazari.category, 'ai');
  assert.ok(dazari.description && dazari.description.length > 0);
  assert.equal(reg.findByName('ذكاء').id, 'ask');
  const ask = reg.findById('ask');
  assert.ok((ask.aliases || []).includes('ai'));
});

test('.دزاري يستخدم شخصية دازاي حرفيًا ويرد نصًا عاديًا بلا أزرار', async () => {
  const cmd = aiCommands.find((c) => c.id === 'dazari');
  const { ctx, calls } = makeCtx();
  await cmd.run(ctx);
  assert.equal(calls.chat.length, 1);
  assert.equal(calls.chat[0][0].role, 'system');
  assert.equal(calls.chat0][0].content, PERSONA);
  assert.equal(calls.chat[0][1].content, 'كيف حالك؟');
  assert.equal(calls.panels.length, 0, 'ما المفروض يرسل أزرارًا');
  assert.equal(calls.replies.length, 1);
  assert.equal(calls.replies[0], 'رد تجريبي');
  assert.equal(calls.typing, 1);
});

test('.ذكاء كما هو: يستخدم تعليمات البوت الافتراضية ويرسل أزرار المتابعة', async () => {
  const ask = aiCommands.find((c) => c.id === 'ask');
  const { ctx, calls } = makeCtx();
  await ask.run(ctx);
  assert.equal(calls.chat.length, 1);
  assert.notEqual(calls.chat[0][0].content, PERSONA);
  assert.equal(calls.panels.length, 1);
  assert.deepEqual(
    calls.panels[0].opts.buttons.map((b) => b.id),
    ['ai:summarize', 'ai:translate', 'ai:voice', 'ai:again']
  );
  assert.equal(calls.replies.length, 0);
});

test('.دزاري يرد برسالة عربية واضحة لما ينقص السؤال', async () => {
  const cmd = aiCommands.find((c) => c.id === 'dazari');
  const { ctx, calls } = makeCtx({ rest: '' });
  await cmd.run(ctx);
  assert.equal(calls.chat.length, 0);
  assert.equal(calls.replies.length, 1);
  assert.ok(calls.replies[0].includes('.دزاري'));
});
