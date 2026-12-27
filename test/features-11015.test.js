/**
 * ملف: test/features-11015.test.js
 * اختبارات 1.10.15: .بروفايل، صانع الملصقات .ملصق، .شوف بكود
 * downloadContentFromMessage، .كتم/.فك_كتم، .كود/.باركود، .لرابط (catbox)،
 * .مخفي عبر relayMessage مع اقتباس DAZAI VERIFIED، .معلومات، و.نشر القوي.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import { buildProfileCard, xpProgress, profileCommands } from '../src/plugins/profile.js';
import { createStickerBuffer, stickerCommands } from '../src/plugins/stickers.js';
import { seeCommand, revealCaption } from '../src/plugins/see.js';
import { muteCommands } from '../src/plugins/mute.js';
import { uploadCommands, uploadToCatbox, extensionOf, CATBOX_API, formatBytes } from '../src/plugins/upload.js';
import { hideTagCommand, buildHidetagMessage } from '../src/plugins/hidetag.js';
import { buildBotInfoLines, infoCommand } from '../src/plugins/info.js';
import { broadcastCommands, chunkList, collectBroadcastTargets, BROADCAST_BATCH_SIZE, HIDDEN_CHAR } from '../src/plugins/broadcast.js';

test('1.10.15: الأوامر الجديدة مسجلة بأسمائها ومرادفاتها وصلاحياتها', () => {
  const reg = buildRegistry();
  assert.equal(reg.findByName('بروفايل').id, 'profile');
  assert.equal(reg.findByName('برفايلي').id, 'profile');
  assert.equal(reg.findByName('ملفي').id, 'profile');
  assert.equal(reg.findByName('كود').id, 'stellarQr');
  assert.equal(reg.findByName('باركود').id, 'stellarQr');
  assert.equal(reg.findByName('كيو').id, 'stellarQr');
  assert.equal(reg.findByName('لرابط').id, 'uploadLink');
  assert.equal(reg.findByName('رابط').id, 'uploadLink');
  assert.equal(reg.findByName('كتم').id, 'muteMember');
  assert.equal(reg.findByName('فك_كتم').id, 'unmuteMember');
  assert.equal(reg.findById('muteMember').adminOnly, true);
  assert.equal(reg.findById('muteMember').groupOnly, true);
  assert.equal(reg.findById('unmuteMember').adminOnly, true);
  assert.equal(reg.findById('unmuteMember').groupOnly, true);
  assert.equal(reg.findByName('نشر').id, 'broadcastStrong');
  assert.equal(reg.findById('broadcastStrong').ownerOnly, true);
  assert.equal(reg.findByName('بث').id, 'broadcast');
  assert.equal(reg.findByName('اذاعه').id, 'broadcast');
  assert.equal(reg.findByName('معلومات').id, 'info');
  assert.equal(reg.findByName('المطور').id, 'developer');
  assert.equal(reg.findByName('مخفي').id, 'hideTag');
  assert.ok(reg.findById('see').aliases.includes('كشف'));
  assert.equal(reg.findByName('الرابط').id, 'groupLink');
});

test('1.10.15: xpProgress يحسب المستوى والشريط والنسبة والمتبقي', () => {
  const p = xpProgress(600, 500);
  assert.equal(p.level, 2);
  assert.equal(p.inLevel, 100);
  assert.equal(p.pct, 20);
  assert.equal(p.bar, '▰▰▱▱▱▱▱▱▱▱');
  assert.equal(p.remaining, 400);
  const empty = xpProgress(0, 500);
  assert.equal(empty.pct, 0);
  assert.equal(empty.bar, '▱▱▱▱▱▱▱▱▱▱');
});

test('1.10.15: .بروفايل يعرض الاسم والعمر والرقم والمستوى والرتبة والتاريخ مع صورة الملف', async () => {
  const reg = buildRegistry();
  const cmd = reg.findById('profile');
  const sent = [];
  const econ = {
    hasUser: () => true,
    getUser: () => ({ xp: 600, name: '', age: 20, phone: '967722222222' }),
    setUser: () => {}
  };
  const ctx = {
    jid: 'g@g.us',
    groupId: 'g@g.us',
    sender: '967711111111@s.whatsapp.net',
    mentions: ['967722222222@s.whatsapp.net'],
    quotedSender: null,
    quotedParticipant: null,
    isOwner: false,
    isGroup: true,
    cfg: { timezone: 'Asia/Aden', botName: 'دزاري', economy: { xpPerLevel: 500 } },
    now: () => Date.UTC(2026, 11, 27, 7, 0, 0),
    economy: econ,
    members: {
      resolve: (j) => ({
        key: '967722222222@s.whatsapp.net',
        name: 'أحمد',
        phone: '967722222222@s.whatsapp.net',
        admin: j === '967722222222@s.whatsapp.net' ? 'admin' : null,
        ids: ['967722222222@s.whatsapp.net']
      }),
      nameOf: () => 'أحمد'
    },
    memberKey: (j) => j,
    memberMention: (j) => ({ text: `@${j.split('@')[0]}`, jids: [j] }),
    sock: { profilePictureUrl: async () => 'https://example.test/pic.jpg' },
    outbound: {
      sendMenuInteractive: async (jid, spec, opts) => {
        sent.push({ jid, spec, opts });
        return { key: { id: 'm1' } };
      }
    },
    reply: async () => {},
    panel: async () => {}
  };
  await cmd.run(ctx);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].spec.imageUrl, 'https://example.test/pic.jpg');
  const body = sent[0].spec.body;
  assert.ok(body.includes('أحمد'));
  assert.ok(body.includes('+967722222222'));
  assert.ok(body.includes('▰▰▱▱▱▱▱▱▱▱'));
  assert.ok(body.includes('20%'));
  assert.ok(body.includes('مشرف'));
  assert.ok(body.includes('التاريخ'));
  assert.equal(sent[0].spec.buttons.some((b) => b.id === 'cmd:menu'), true);
  assert.equal(sent[0].spec.buttons.some((b) => b.id === 'cmd:developer'), true);
});

test('1.10.15: .بروفايل يرد برسالة واضحة إذا ما فيه بيانات للعضو', async () => {
  const cmd = profileCommands[0];
  const replies = [];
  const ctx = {
    jid: 'g@g.us',
    groupId: 'g@g.us',
    sender: '967711111111@s.whatsapp.net',
    mentions: ['967799999999@s.whatsapp.net'],
    cfg: { timezone: 'Asia/Aden', botName: 'دزاري' },
    economy: { hasUser: () => false, getUser: () => ({ xp: 0 }) },
    members: { resolve: () => ({}) },
    memberKey: (j) => j,
    memberMention: (j) => ({ text: `@${j.split('@')[0]}`, jids: [j] }),
    reply: async (text) => replies.push(text),
    panel: async () => {}
  };
  await cmd.run(ctx);
  assert.equal(replies.length, 1);
  assert.ok(replies[0].includes('ما فيه بيانات'));
});

test('1.10.15: صانع الملصقات يستخدم wa-sticker-formatter بالإعدادات المطلوبة', async () => {
  const seen = [];
  let sentBuffer = null;
  class FakeSticker {
    constructor(buffer, options) {
      seen.push({ buffer, options });
    }
    async toBuffer() {
      return Buffer.from('WEBP');
    }
  }
  const out = await createStickerBuffer(Buffer.from('IMG'), {
    loader: async () => ({ Sticker: FakeSticker, StickerTypes: { FULL: 'full' } })
  });
  assert.equal(out.toString(), 'WEBP');
  assert.equal(seen[0].options.pack, 'DAZAI BOT');
  assert.equal(seen[0].options.author, 'بوت دازاي');
  assert.equal(seen[0].options.type, 'full');
  assert.equal(seen[0].options.quality, 45);
  assert.ok(sentBuffer === null);

  const cmd = stickerCommands.find((c) => c.id === 'sticker');
  const reactions = [];
  const ctx = {
    jid: 'g@g.us',
    key: { id: 'cmd1' },
    quoted: { imageMessage: { mimetype: 'image/jpeg' } },
    quotedRaw: { imageMessage: { mimetype: 'image/jpeg' } },
    rest: '',
    args: [],
    logger: { warn() {} },
    downloadMedia: async () => ({ buffer: Buffer.from('IMG'), tooBig: false, mimetype: 'image/jpeg' }),
    stickerLibraryLoader: async () => ({ Sticker: FakeSticker, StickerTypes: { FULL: 'full' } }),
    sendSticker: async (buffer) => {
      sentBuffer = buffer;
    },
    sock: {
      sendMessage: async (jid, content) => {
        if (content.react) reactions.push(content.react.text);
      }
    },
    reply: async () => {}
  };
  await cmd.run(ctx);
  assert.ok(sentBuffer);
  assert.equal(sentBuffer.toString(), 'WEBP');
  assert.deepEqual(reactions, ['⏳', '✨']);
});

test('1.10.15: .ملصق يرفض فيديو أطول من 8 ثواني برسالة عربية', async () => {
  const cmd = stickerCommands.find((c) => c.id === 'sticker');
  const replies = [];
  const ctx = {
    jid: 'g@g.us',
    quoted: { videoMessage: { mimetype: 'video/mp4', seconds: 12 } },
    quotedRaw: { videoMessage: { mimetype: 'video/mp4', seconds: 12 } },
    rest: '',
    args: [],
    reply: async (text) => replies.push(text)
  };
  await cmd.run(ctx);
  assert.equal(replies.length, 1);
  assert.ok(replies[0].includes('أقل من 8 ثواني'));
});

test('1.10.15: .شوف يستخدم downloadContentFromMessage ويجمع البث ويعطي تعليق «تم كشف الصورة المخفي»', async () => {
  const cmd = seeCommand;
  const types = [];
  const sent = [];
  const vault = {
    downloadContent: async (media, type) => {
      types.push(type);
      return (async function* () {
        yield Buffer.from([1, 2]);
        yield Buffer.from([3]);
      })();
    }
  };
  const ctx = {
    jid: 'c@s.whatsapp.net',
    sender: 'owner@s.whatsapp.net',
    isOwner: true,
    quotedId: 'Q1',
    quotedParticipant: 'u@s.whatsapp.net',
    quotedRaw: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg', mediaKey: Buffer.alloc(32, 1) } } } },
    quoted: {},
    runtime: { viewOnceVault: vault },
    cfg: { limits: { maxMediaBytes: 100000 } },
    logger: { error() {}, warn() {}, debug() {}, info() {} },
    downloadMedia: async () => {
      throw new Error('should not fall back');
    },
    reply: async () => {},
    sendImage: async (buffer, caption, mimetype, opts) => sent.push({ buffer, caption, mimetype, opts }),
    sendVideo: async () => {},
    sendAudio: async () => {}
  };
  await cmd.run(ctx);
  assert.deepEqual(types, ['image']);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].buffer, Buffer.from([1, 2, 3]));
  assert.equal(sent[0].caption, 'تم كشف الصورة المخفي');
  assert.equal(revealCaption('video'), 'تم كشف الفيديو المخفي');
  assert.equal(revealCaption('audio'), 'تم كشف الصوت المخفي');
});

function muteCtx() {
  const state = { muted: [] };
  const replies = [];
  const media = { owner: '967799999999@s.whatsapp.net' };
  return {
    state,
    replies,
    ctx: {
      jid: 'g@g.us',
      groupId: 'g@g.us',
      sender: '967711111111@s.whatsapp.net',
      mentions: ['967722222222@s.whatsapp.net'],
      quotedSender: null,
      quotedParticipant: null,
      cfg: { owners: ['967778668253'] },
      metadata: {
        ...media,
        participants: [
          { id: '967711111111@s.whatsapp.net', admin: 'admin' },
          { id: '967722222222@s.whatsapp.net' },
          { id: '967799999999@s.whatsapp.net', admin: 'superadmin' },
          { id: '967700000009@s.whatsapp.net' }
        ]
      },
      sock: { user: { id: '967700000009@s.whatsapp.net' } },
      botJid: '967700000009@s.whatsapp.net',
      members: {
        resolve: (j) => {
          const id = String(j);
          if (id.includes('999999')) return { admin: 'superadmin', ids: [id] };
          if (id.includes('000009')) return { admin: null, ids: [id] };
          return { admin: null, ids: [id, id.replace('@s.whatsapp.net', '@lid')] };
        }
      },
      memberKey: (j) => j,
      memberMention: (j) => ({ text: `@${j.split('@')[0]}`, jids: [j] }),
      groups: {
        get: () => ({ ...state }),
        update: (jid, patch) => {
          Object.assign(state, patch);
        }
      },
      panel: async (title, lines, opts) => replies.push({ title, lines, opts }),
      reply: async (text) => replies.push({ text })
    }
  };
}

test('1.10.15: .كتم/.فك_كتم يحفظون الأعضاء ويحمون المالك والبوت وصاحب المجموعة بلا مسح التحذيرات', async () => {
  const mute = muteCommands.find((c) => c.id === 'muteMember');
  const unmute = muteCommands.find((c) => c.id === 'unmuteMember');
  const t = muteCtx();
  await mute.run(t.ctx);
  assert.deepEqual(t.state.muted, ['967722222222@s.whatsapp.net']);
  assert.ok(t.replies[0].lines.join('\n').includes('مستقل عن التحذيرات'));

  // فك الكتم لا يمس التحذيرات (لا نستدعي resetWarns أصلًا)
  let resetCalled = 0;
  t.ctx.economy = { resetWarns: () => { resetCalled += 1; } };
  t.ctx.memberKey = (j) => j;
  await unmute.run(t.ctx);
  assert.deepEqual(t.state.muted, []);
  assert.equal(resetCalled, 0);

  // حماية: صاحب البوت
  const t2 = muteCtx();
  t2.ctx.mentions = ['967778668253@s.whatsapp.net'];
  await mute.run(t2.ctx);
  assert.ok(JSON.stringify(t2.replies[0]).includes('صاحب البوت'));

  // حماية: البوت نفسه
  const t3 = muteCtx();
  t3.ctx.mentions = ['967700000009@s.whatsapp.net'];
  await mute.run(t3.ctx);
  assert.ok(JSON.stringify(t3.replies[0]).includes('نفسي'));

  // حماية: صاحب المجموعة (superadmin)
  const t4 = muteCtx();
  t4.ctx.mentions = ['967799999999@s.whatsapp.net'];
  await mute.run(t4.ctx);
  assert.ok(JSON.stringify(t4.replies[0]).includes('صاحب المجموعة'));
});

test('1.10.15: .لرابط يرفع إلى catbox.moe ويعرض الرابط والحجم', async () => {
  assert.equal(extensionOf('image', 'image/png'), 'png');
  assert.equal(extensionOf('video', 'video/mp4'), 'mp4');
  const calls = [];
  const url = await uploadToCatbox(Buffer.from('hello'), {
    filename: 'a.jpg',
    mimetype: 'image/jpeg',
    fetchImpl: async (u, init) => {
      calls.push({ u, init });
      return { ok: true, status: 200, text: async () => 'https://files.catbox.moe/abc.jpg' };
    }
  });
  assert.equal(url, 'https://files.catbox.moe/abc.jpg');
  assert.equal(calls[0].u, CATBOX_API);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.body.get('reqtype'), 'fileupload');
  assert.ok(calls[0].init.body.get('fileToUpload'));

  const cmd = uploadCommands[0];
  const panels = [];
  const ctx = {
    jid: 'c@s.whatsapp.net',
    quoted: { imageMessage: { mimetype: 'image/jpeg' } },
    quotedRaw: { imageMessage: { mimetype: 'image/jpeg' } },
    quotedId: 'Q1',
    args: [],
    rest: '',
    downloadMedia: async () => ({ buffer: Buffer.from('1234567890'), tooBig: false, mimetype: 'image/jpeg' }),
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => 'https://files.catbox.moe/xyz.jpg' }),
    panel: async (title, lines) => panels.push({ title, lines }),
    reply: async (text) => panels.push({ text })
  };
  await cmd.run(ctx);
  const joined = panels[0].lines.join('\n');
  assert.ok(joined.includes('https://files.catbox.moe/xyz.jpg'));
  assert.ok(joined.includes(formatBytes(10)));
});

test('1.10.15: .مخفي عبر relayMessage مع mentions واقتباس getVerified', async () => {
  const cmd = hideTagCommand;
  const relayed = [];
  const ctx = {
    jid: 'g@g.us',
    isOwner: true,
    isGroup: true,
    rest: 'تنبيه سري',
    args: ['تنبيه', 'سري'],
    metadata: {
      participants: [
        { id: '111@lid' },
        { id: '222@lid' }
      ]
    },
    sock: {
      user: { id: 'bot@s.whatsapp.net' },
      relayMessage: async (jid, message, opts) => relayed.push({ jid, message, opts })
    },
    outbound: { send: async () => {} },
    reply: async () => {}
  };
  await cmd.run(ctx);
  assert.equal(relayed.length, 1);
  const msg = relayed[0].message.extendedTextMessage;
  assert.equal(msg.text, 'تنبيه سري');
  assert.deepEqual(msg.contextInfo.mentionedJid, ['111@lid', '222@lid']);
  assert.equal(msg.contextInfo.quotedMessage.locationMessage.name, 'DAZAI VERIFIED ✅');
  assert.ok(msg.contextInfo.quotedMessage.locationMessage.vcard.includes('𝐃𝐀𝐙𝐀𝐈 𝐁𝐎𝐓'));
  assert.equal(msg.contextInfo.participant, '0@s.whatsapp.net');
  assert.equal(msg.contextInfo.remoteJid, 'status@broadcast');
  const direct = buildHidetagMessage('س', ['1@lid'], 5);
  assert.equal(direct.extendedTextMessage.contextInfo.stanzaId, 'DAZAI_VERIFIED_5');
});

test('1.10.15: .معلومات يعرض الدردشات والمجموعات والخاصة ووقت التنفيذ والمعالج والذاكرة بلا روابط', async () => {
  const now = Date.now();
  const ctx = {
    cfg: { botName: 'دزاري', version: '1.10.15' },
    runtime: { connected: true, startedAt: now - 60000, chats: new Set(['a@g.us', 'b@s.whatsapp.net']) },
    sock: {
      groupFetchAllParticipating: async () => ({ 'a@g.us': { participants: [] }, 'c@g.us': { participants: [] } })
    },
    receivedAt: now - 50
  };
  const lines = await buildBotInfoLines(ctx);
  const text = lines.join('\n');
  assert.ok(text.includes('الدردشات: 3'));
  assert.ok(text.includes('المجموعات: 2'));
  assert.ok(text.includes('الخاصة: 1'));
  assert.ok(text.includes('وقت التنفيذ'));
  assert.ok(text.includes('المعالج'));
  assert.ok(text.includes('RAM النظام'));
  assert.ok(text.includes('ذاكرة العملية'));
  assert.ok(!text.includes('http'), 'لا روابط خارجية');
  const cmd = infoCommand;
  const panels = [];
  await cmd.run({ ...ctx, panel: async (title, l) => panels.push({ title, l }) });
  assert.ok(panels[0].title.includes('معلومات البوت'));
});

test('1.10.15: .نشر يرسل بدفعات 100 مع منشن مخفي وتقارير تقدّم وإحصائيات', async () => {
  assert.deepEqual(chunkList(Array.from({ length: 205 }, (_, i) => i).map(String), 100).map((c) => c.length), [100, 100, 5]);
  assert.equal(BROADCAST_BATCH_SIZE, 100);
  const groups = {
    'g1@g.us': { participants: [{ id: '1@lid' }, { id: '2@lid' }] },
    'g2@g.us': { participants: [{ id: '3@lid' }] }
  };
  const sent = [];
  const progress = [];
  const panels = [];
  const ctx = {
    jid: 'owner@s.whatsapp.net',
    isOwner: true,
    rest: 'رسالة مهمة',
    args: ['رسالة', 'مهمة'],
    runtime: { chats: new Set(['p@s.whatsapp.net', 'g1@g.us']) },
    sock: { groupFetchAllParticipating: async () => groups },
    outbound: {
      send: async (jid, content, opts) => {
        sent.push({ jid, content, opts });
        return { key: { id: 'x' } };
      },
      sendText: async (jid, text) => progress.push({ jid, text })
    },
    panel: async (title, lines) => panels.push({ title, lines }),
    reply: async () => {}
  };
  const targets = await collectBroadcastTargets(ctx);
  assert.equal(targets.length, 3);
  const cmd = broadcastCommands[0];
  await cmd.run(ctx);
  assert.equal(sent.length, 3);
  const groupSent = sent.find((s) => s.jid === 'g1@g.us');
  assert.ok(groupSent.content.text.includes('رسالة مهمة'));
  assert.ok(groupSent.content.text.includes(HIDDEN_CHAR));
  assert.deepEqual(groupSent.content.mentions, ['1@lid', '2@lid']);
  const priv = sent.find((s) => s.jid === 'p@s.whatsapp.net');
  assert.equal(priv.content.mentions, undefined);
  assert.equal(progress.length, 1);
  assert.ok(progress[0].text.includes('تقدّم النشر'));
  const finalText = panels[0].lines.join('\n');
  assert.ok(finalText.includes('أُرسلت: 3'));
});
