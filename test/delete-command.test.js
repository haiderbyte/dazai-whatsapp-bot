/**
 * ملف: test/delete-command.test.js
 * اختبار أمر «.حذف» (للمشرفين في المجموعات): يحذف الرسالة المردود عليها للجميع
 * عبر sock.sendMessage(chat, { delete: { remoteJid, fromMe, id, participant } }).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { adminCommands } from '../src/plugins/admin.js';
import { emojiForCommand } from '../src/data/command-meta.js';

const cmd = adminCommands.find((c) => c.id === 'deleteMsg');

function makeCtx(over = {}) {
  const sent = [];
  const replies = [];
  const ctx = {
    jid: '120363000000000000@g.us',
    sock: {
      user: { id: '967778668253:1@s.whatsapp.net' },
      sendMessage: async (...args) => {
        sent.push(args);
        return { key: { id: 'ok' } };
      }
    },
    botIsAdmin: true,
    quotedId: 'ABC123',
    quotedParticipant: '967700000000@s.whatsapp.net',
    quotedFromMe: false,
    reply: async (text) => {
      replies.push(String(text));
      return text;
    },
    panel: async (title, lines) => {
      replies.push(`${title}\n${(lines || []).join('\n')}`);
      return true;
    },
    ...over
  };
  return { ctx, sent, replies };
}

test('.حذف مسجّل في قسم المشرفين بإيموجي وللمجموعات فقط', () => {
  assert.ok(cmd);
  assert.equal(cmd.name, 'حذف');
  assert.equal(cmd.category, 'admin');
  assert.equal(cmd.adminOnly, true);
  assert.equal(cmd.groupOnly, true);
  assert.ok(emojiForCommand(cmd));
});

test('.حذف يحذف الرسالة المردود عليها للجميع', async () => {
  const { ctx, sent, replies } = makeCtx();
  await cmd.run(ctx);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], ctx.jid);
  assert.deepEqual(sent[0][1], {
    delete: {
      remoteJid: ctx.jid,
      fromMe: false,
      id: 'ABC123',
      participant: '967700000000@s.whatsapp.net'
    }
  });
  assert.match(replies[0], /تم حذف الرسالة/);
});

test('.حذف يشتغل على رسالة البوت/المالك نفسها (fromMe)', async () => {
  const { ctx, sent } = makeCtx({
    quotedFromMe: true,
    quotedParticipant: '967778668253@s.whatsapp.net'
  });
  await cmd.run(ctx);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][1].delete.fromMe, true);
  assert.equal(sent[0][1].delete.id, 'ABC123');
});

test('.حذف بلا رد يطلب الرد على الرسالة', async () => {
  const { ctx, sent, replies } = makeCtx({ quotedId: null });
  await cmd.run(ctx);
  assert.equal(sent.length, 0);
  assert.match(replies[0], /رد على الرسالة/);
});

test('.حذف بدل ما يكون البوت مشرفًا يرد بالعربية', async () => {
  const { ctx, sent, replies } = makeCtx({ botIsAdmin: false });
  await cmd.run(ctx);
  assert.equal(sent.length, 0);
  assert.match(replies[0], /مشرف/);
});
