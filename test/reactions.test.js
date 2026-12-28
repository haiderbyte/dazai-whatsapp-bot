/**
 * ملف: test/reactions.test.js
 * اختبارات تفاعل الأوامر (1.10.26): الإيموجي حسب الأمر، تخطّي المالك، وأمر «.تفاعل».
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry, withCommandReactions, DEFAULT_REACTIONS } from '../src/commands/index.js';
import { reactionsEnabled, setReactionsEnabled } from '../src/data/reactions.js';
import { reactionToggleCommand } from '../src/plugins/reaction-toggle.js';

function liveCtx(overrides = {}) {
  const reacts = [];
  const replies = [];
  const ctx = {
    cfg: { prefixes: ['.'] },
    jid: 'g@g.us',
    sender: '9677@s.whatsapp.net',
    key: { id: 'k1', remoteJid: 'g@g.us' },
    msg: { key: { id: 'k1', remoteJid: 'g@g.us' } },
    isOwner: false,
    args: [],
    rest: '',
    sock: {
      user: { id: '9677:1@s.whatsapp.net' },
      sendPresenceUpdate: async () => {},
      sendMessage: async (_jid, content) => {
        if (content?.react) reacts.push(content.react.text);
        return null;
      }
    },
    reply: async (t) => replies.push(String(t)),
    panel: async (title, lines) => replies.push(`${title}\n${(lines || []).join('\n')}`),
    ...overrides
  };
  return { ctx, reacts, replies };
}

test('1.10.26: التفاعل يبدأ بـ⏳ ثم إيموجي الأمر عند النجاح', async () => {
  const cmd = withCommandReactions({ id: 'download', name: 'تحميل', category: 'tools', async run() { return null; } });
  const { ctx, reacts } = liveCtx();
  await cmd.run(ctx);
  assert.deepEqual(reacts, [DEFAULT_REACTIONS.running, '📥']);
});

test('1.10.26: التفاعل يرسل ❌ عند فشل الأمر', async () => {
  const cmd = withCommandReactions({ id: 'x1', name: 'امر_تجربه', category: 'tools', async run() { throw new Error('boom'); } });
  const { ctx, reacts } = liveCtx();
  await assert.rejects(() => cmd.run(ctx));
  assert.equal(reacts.at(-1), '❌');
});

test('1.10.26: لا تفاعل على رسائل المالك ولا عند إيقافه', async () => {
  const cmd = withCommandReactions({ id: 'menu', name: 'قائمة', category: 'general', async run() { return null; } });
  const owner = liveCtx({ isOwner: true });
  await cmd.run(owner.ctx);
  assert.equal(owner.reacts.length, 0);

  setReactionsEnabled(false);
  assert.equal(reactionsEnabled(), false);
  const normal = liveCtx();
  await cmd.run(normal.ctx);
  assert.equal(normal.reacts.length, 0);
  setReactionsEnabled(true);
  assert.equal(reactionsEnabled(), true);
});

test('1.10.26: أمر «.تفاعل» يشغّل ويوقف ويحفظ الحالة', async () => {
  assert.equal(reactionToggleCommand.ownerOnly, true);
  const off = liveCtx({ args: ['ايقاف'], rest: 'ايقاف' });
  await reactionToggleCommand.run(off.ctx);
  assert.equal(reactionsEnabled(), false);
  const on = liveCtx({ args: ['تشغيل'], rest: 'تشغيل' });
  await reactionToggleCommand.run(on.ctx);
  assert.equal(reactionsEnabled(), true);
  const status = liveCtx();
  await reactionToggleCommand.run(status.ctx);
  assert.ok(status.replies.join('\n').includes('مفعّل'));
});

test('1.10.26: التفاعل يغطي أوامر القوائم أيضًا', () => {
  const reg = buildRegistry();
  for (const id of ['menu', 'groupMenu', 'help']) {
    const cmd = reg.findById(id);
    assert.ok(cmd, `أمر مفقود: ${id}`);
    assert.equal(typeof cmd.run, 'function');
  }
  const menu = reg.findById('menu');
  const flame = liveCtx({ now: () => Date.now(), registry: reg, outbound: { send: async () => null, typing: async () => {} } });
  return menu.run(flame.ctx).then(
    () => assert.ok(flame.reacts.includes(DEFAULT_REACTIONS.running)),
    () => assert.ok(flame.reacts.includes(DEFAULT_REACTIONS.running))
  );
});
