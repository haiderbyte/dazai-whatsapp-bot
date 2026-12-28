/**
 * ملف: test/lid-mentions-11016.test.js
 * اختبارات 1.10.16: تحويل @lid إلى رقم الهاتف عبر خريطة Baileys (lid-resolver)
 * في .معلومات_المجموعه، مع ذاكرة مؤقتة وعدم كسر الفشل،
 * وتشغيل npm install تلقائيًا في .تحديث، ورسالة .ملصق التي تذكر npm install.
 * 1.10.23: .منشن و.مخفي يستخدمان p.id (LID) بلا تحويل كما في GataBot/LoliBot.
 * 1.11.4: .تحديث يسحب الكود فعليًا (git pull) قبل npm install وإعادة التشغيل.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import { tagAllCommand, groupMentionTargets } from '../src/plugins/tagall.js';
import { groupInfoCommand } from '../src/plugins/groupinfo.js';
import { hideTagCommand } from '../src/plugins/hidetag.js';
import { updateCommand, runGitPull, describePull, runNpmInstall } from '../src/plugins/update.js';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stickerCommands } from '../src/plugins/stickers.js';
import {
  normalizePnJid,
  resolveLidsToPns,
  resolveLidToPn,
  clearLidCache,
  lidCacheSize,
  rememberLidMapping
} from '../src/lib/lid-resolver.js';

const LID_GROUP = {
  subject: 'مجموعة LID',
  participants: [
    { id: '159266497376496@lid', admin: 'superadmin' },
    { id: '174561094053905@lid', admin: 'admin' },
    { id: '999999999999999@lid' }
  ]
};

const PN_BY_LID = {
  '159266497376496@lid': '967711111111:0@s.whatsapp.net',
  '174561094053905@lid': '967722222222@s.whatsapp.net',
  '999999999999999@lid': '967733333333@s.whatsapp.net'
};

function mockSock(map = PN_BY_LID, { fail = [] } = {}) {
  const calls = [];
  return {
    calls,
    sock: {
      signalRepository: {
        lidMapping: {
          async getPNForLID(lid) {
            calls.push(lid);
            if (fail.includes(lid)) throw new Error('boom');
            return map[lid] || null;
          }
        }
      }
    }
  };
}

const makeCtx = ({ metadata, rest = '', sock = null, extra = {} }) => {
  const sends = [];
  const panels = [];
  return {
    sends,
    panels,
    ctx: {
      jid: 'g@g.us',
      sender: '967711111111@s.whatsapp.net',
      isOwner: true,
      isGroup: true,
      isAdmin: true,
      metadata,
      sock,
      rest,
      args: rest ? rest.split(/\s+/) : [],
      cfg: { version: '1.10.16' },
      reply: async (body, opts = {}) => sends.push({ body, opts }),
      panel: async (title, lines, opts = {}) => panels.push({ title, lines, opts }),
      outbound: {
        sendText: async (jid, body, opts = {}) => sends.push({ jid, body, opts })
      },
      ...extra
    }
  };
};

test('1.10.16: الأوامر مسجّلة وتتجاوز النسخ القديمة في السجل', () => {
  const reg = buildRegistry();
  assert.equal(reg.findByName('منشن').id, 'tagAll');
  assert.equal(reg.findById('tagAll'), tagAllCommand);
  assert.equal(reg.findById('groupInfo'), groupInfoCommand);
  assert.equal(reg.findById('hideTag'), hideTagCommand);
  assert.equal(reg.findById('update'), updateCommand);
  assert.match(reg.findById('update').description, /GitHub/);
  // أمر .منشن ما زال للمشرفين/المجموعات
  assert.equal(reg.findById('tagAll').adminOnly, true);
  assert.equal(reg.findById('tagAll').groupOnly, true);
});

test('normalizePnJid يطبّع لاحقة الجهاز ويقبل الكائنات ويرفض غير الأرقام', () => {
  assert.equal(normalizePnJid('967711111111:0@s.whatsapp.net'), '967711111111@s.whatsapp.net');
  assert.equal(normalizePnJid('967711111111@s.whatsapp.net'), '967711111111@s.whatsapp.net');
  assert.equal(normalizePnJid({ pn: '967722222222:3@s.whatsapp.net' }), '967722222222@s.whatsapp.net');
  assert.equal(normalizePnJid(''), null);
  assert.equal(normalizePnJid('abc@s.whatsapp.net'), null);
});

test('lid-resolver يحوّل ويستفيد من الذاكرة المؤقتة ولا يعيد الاستعلام', async () => {
  clearLidCache();
  const { sock, calls } = mockSock();
  const first = await resolveLidsToPns(['159266497376496@lid', '174561094053905@lid'], sock);
  assert.equal(first.get('159266497376496@lid'), '967711111111@s.whatsapp.net');
  assert.equal(first.get('174561094053905@lid'), '967722222222@s.whatsapp.net');
  assert.equal(calls.length, 2);
  const again = await resolveLidToPn('159266497376496@lid', sock);
  assert.equal(again, '967711111111@s.whatsapp.net');
  assert.equal(calls.length, 2, 'الاستعلام الثاني من الذاكرة المؤقتة');
  assert.ok(lidCacheSize() >= 2);
  rememberLidMapping('888888888888888@lid', '967788888888:0@s.whatsapp.net');
  assert.equal(await resolveLidToPn('888888888888888@lid', null), '967788888888@s.whatsapp.net');
});

test('lid-resolver يستخدم getPNsForLIDs الدفعية أولًا إن توفرت', async () => {
  clearLidCache();
  let batchCalls = 0;
  let singleCalls = 0;
  const sock = {
    signalRepository: {
      lidMapping: {
        async getPNsForLIDs(lids) {
          batchCalls += 1;
          return lids.map((lid) => ({ lid, pn: '967700000001:0@s.whatsapp.net' }));
        },
        async getPNForLID() {
          singleCalls += 1;
          return null;
        }
      }
    }
  };
  const map = await resolveLidsToPns(['111111111111111@lid', '222222222222222@lid'], sock);
  assert.equal(batchCalls, 1);
  assert.equal(singleCalls, 0);
  assert.equal(map.get('111111111111111@lid'), '967700000001@s.whatsapp.net');
});

test('.منشن 1.10.23: يستخدم p.id (LID) في mentions والنص معًا كما في GataBot/LoliBot', async () => {
  clearLidCache();
  const { sock, calls } = mockSock();
  const { ctx, sends } = makeCtx({ metadata: LID_GROUP, rest: 'اجتماع الليلة', sock });
  await tagAllCommand.run(ctx);
  assert.equal(sends.length, 1);
  const { body, opts } = sends[0];
  assert.ok(body.includes('اجتماع الليلة'));
  assert.ok(body.includes('@159266497376496'));
  assert.ok(body.includes('@174561094053905'));
  assert.ok(body.includes('@999999999999999'));
  assert.deepEqual(opts.mentions, [
    '159266497376496@lid',
    '174561094053905@lid',
    '999999999999999@lid'
  ]);
  for (const jid of opts.mentions) assert.ok(body.includes(`@${jid.split('@')[0]}`));
  assert.equal(calls.length, 0, 'لا يحوّل LID إلى رقم هاتف');
});

test('.منشن 1.10.23: يفضّل id حتى لو وُجد phoneNumber (مجموعة LID)', async () => {
  clearLidCache();
  const { sock, calls } = mockSock();
  const meta = {
    participants: [
      { id: '555555555555555@lid', phoneNumber: '967755555555@s.whatsapp.net' },
      { id: '666666666666666@lid' }
    ]
  };
  const { ctx, sends } = makeCtx({ metadata: meta, sock });
  await tagAllCommand.run(ctx);
  assert.equal(calls.length, 0);
  assert.deepEqual(sends[0].opts.mentions, ['555555555555555@lid', '666666666666666@lid']);
  assert.ok(sends[0].body.includes('@555555555555555'));
  assert.ok(sends[0].body.includes('@666666666666666'));
});

test('.منشن 1.10.23: يعمل حتى لو فشلت خريطة LID (لا يعتمد عليها)', async () => {
  clearLidCache();
  const { sock } = mockSock(PN_BY_LID, { fail: ['159266497376496@lid'] });
  const { ctx, sends } = makeCtx({ metadata: LID_GROUP, sock });
  await tagAllCommand.run(ctx);
  const { body, opts } = sends[0];
  assert.deepEqual(opts.mentions, [
    '159266497376496@lid',
    '174561094053905@lid',
    '999999999999999@lid'
  ]);
  for (const jid of opts.mentions) assert.ok(body.includes(`@${jid.split('@')[0]}`));
});

test('.منشن بلا اتصال/خريطة يعمل كما هو (LID أصلي)', async () => {
  clearLidCache();
  const { ctx, sends } = makeCtx({ metadata: { participants: ['444444444444444@lid'] } });
  await tagAllCommand.run(ctx);
  assert.deepEqual(sends[0].opts.mentions, ['444444444444444@lid']);
  assert.ok(sends[0].body.includes('@444444444444444'));
});

test('.منشن مع مجموعة كبيرة يقسّم الإشارات لدفعات (40 في الرسالة)', async () => {
  clearLidCache();
  const big = {
    participants: Array.from({ length: 45 }, (_, i) => ({
      id: `${100000000000000 + i}@lid`,
      phoneNumber: `9677${String(i).padStart(8, '0')}@s.whatsapp.net`
    }))
  };
  const { ctx, sends } = makeCtx({ metadata: big, rest: 'تنبيه' });
  await tagAllCommand.run(ctx);
  assert.equal(sends.length, 2);
  assert.equal(sends[0].opts.mentions.length, 40);
  assert.equal(sends[1].opts.mentions.length, 5);
  assert.ok(sends[1].body.includes('(2/2)'));
});

test('.مخفي (hidetag) 1.10.23: يستخدم p.id (LID) في mentions بلا تحويل', async () => {
  clearLidCache();
  const { sock, calls } = mockSock();
  const { ctx, sends } = makeCtx({ metadata: LID_GROUP, rest: 'تنبيه سري', sock });
  await hideTagCommand.run(ctx);
  assert.equal(sends.length, 1);
  assert.equal(sends[0].body, 'تنبيه سري');
  assert.deepEqual(sends[0].opts.mentions, [
    '159266497376496@lid',
    '174561094053905@lid',
    '999999999999999@lid'
  ]);
  assert.equal(calls.length, 0);
});

test('.معلومات_المجموعه يعرض مشرفي @lid بأرقامهم المحوّلة، وغير المحوّل يبقى اسمه', async () => {
  clearLidCache();
  const { sock } = mockSock(PN_BY_LID, { fail: ['174561094053905@lid'] });
  const meta = {
    subject: 'مجموعة',
    participants: [
      { id: '159266497376496@lid', admin: 'superadmin' },
      { id: '174561094053905@lid', notify: 'مشرف بلا رقم', admin: 'admin' }
    ]
  };
  const { ctx, sends } = makeCtx({ metadata: meta, sock });
  await groupInfoCommand.run(ctx);
  const { body, opts } = sends[0];
  assert.ok(body.includes('@967711111111'));
  assert.ok(body.includes('مشرف بلا رقم'));
  assert.ok(!body.includes('159266497376496'));
  assert.ok(opts.mentions.includes('967711111111@s.whatsapp.net'));
});

test('.معلومات_المجموعه يرسل صورة المجموعة إن وُجدت', async () => {
  clearLidCache();
  const sent = [];
  const { ctx } = makeCtx({
    metadata: LID_GROUP,
    extra: {
      groupPictureUrl: async () => 'https://example.test/group.jpg',
      outbound: {
        send: async (jid, content, opts) => sent.push({ jid, content, opts }),
        sendText: async () => {}
      }
    }
  });
  await groupInfoCommand.run(ctx);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].content.image.url, 'https://example.test/group.jpg');
  assert.ok(sent[0].content.caption.includes('معلومات المجموعة'));
});

test('groupMentionTargets يمنع التكرار ويرجع مشاركًا واحدًا لنفس الشخص', async () => {
  clearLidCache();
  const meta = {
    participants: [
      { id: '555@lid', phoneNumber: '967755555555@s.whatsapp.net' },
      { id: '555@lid' }
    ]
  };
  const sock = {
    signalRepository: {
      lidMapping: {
        async getPNForLID(lid) {
          return lid === '555@lid' ? '967755555555@s.whatsapp.net' : null;
        }
      }
    }
  };
  const list = await groupMentionTargets(meta, sock);
  assert.equal(list.length, 1);
  assert.equal(list[0].jid, '555@lid');
});

test('.تحديث يسحب الكود ثم يشغّل npm install قبل جدولة إعادة التشغيل', async () => {
  const events = [];
  let scheduled = false;
  const { ctx, panels } = makeCtx({
    metadata: null,
    extra: {
      fetch: async () => ({
        ok: true,
        json: async () => [
          {
            sha: 'abcdef1234567890',
            html_url: 'https://github.com/haiderbyte/dazai-whatsapp-bot/commit/abcdef1',
            commit: { message: 'v1.10.16: إصلاح المنشن', author: { date: '2026-12-27T05:30:00Z' } }
          }
        ]
      }),
      gitPull: async () => {
        events.push('git');
        return { ok: true, changed: true, upToDate: false, summary: '1 file changed, 1 insertion(+)' };
      },
      installDeps: async () => {
        events.push('npm');
        return { ok: true, status: 0, error: '' };
      },
      scheduleRestart: () => {
        events.push('restart');
        scheduled = true;
      }
    }
  });
  await updateCommand.run(ctx);
  assert.deepEqual(events, ['git', 'npm', 'restart'], 'git pull ثم npm install ثم إعادة التشغيل');
  assert.equal(scheduled, true);
  assert.equal(panels.length, 1);
  const text = panels[0].lines.join('\n');
  assert.ok(text.includes('git pull') || text.includes('تم سحب آخر كود من GitHub'));
  assert.ok(text.includes('npm install'));
  assert.ok(text.includes('1.10.16'));
});

test('.تحديث يخبر بتعذّر تثبيت الحزم ويستمر بإعادة التشغيل', async () => {
  let scheduled = false;
  const { ctx, panels } = makeCtx({
    metadata: null,
    extra: {
      fetch: async () => ({
        ok: true,
        json: async () => [{ sha: 'abc1234', commit: { message: 'x' } }]
      }),
      gitPull: async () => ({ ok: true, changed: false, upToDate: true }),
      installDeps: async () => ({ ok: false, status: 1, error: 'network' }),
      scheduleRestart: () => {
        scheduled = true;
      }
    }
  });
  await updateCommand.run(ctx);
  assert.ok(panels[0].lines.join('\n').includes('npm install يدويًا'));
  assert.equal(scheduled, true);
});

test('.تحديث يقول إن المجلد مو مستودع Git وما يرمي خطأ', async () => {
  const { ctx, panels } = makeCtx({
    metadata: null,
    extra: {
      fetch: async () => ({ ok: true, json: async () => [{ sha: 'abc1234', commit: { message: 'x' } }] }),
      gitPull: async () => ({ ok: false, reason: 'not_git', error: 'مجلد البوت ليس مستودع Git' }),
      installDeps: async () => ({ ok: true, status: 0, error: '' }),
      scheduleRestart: () => {}
    }
  });
  await updateCommand.run(ctx);
  const text = panels[0].lines.join('\n');
  assert.ok(text.includes('مو نسخة Git'));
  assert.ok(text.includes('npm install'));
});

test('runGitPull يسحب من origin main ويرجع changed/upToDate حسب المخرجات', async () => {
  const calls = [];
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dazai-git-'));
  mkdirSync(path.join(dir, '.git'));
  try {
    const exec = async (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      return { stdout: 'Updating abc..def\nFast-forward\n src/a.js | 2 +-\n 1 file changed, 1 insertion(+), 1 deletion(-)', stderr: '' };
    };
    const pulled = await runGitPull(dir, { exec });
    assert.equal(pulled.ok, true);
    assert.equal(pulled.changed, true);
    assert.equal(calls[0].cmd, 'git');
    assert.deepEqual(calls[0].args, ['pull', '--ff-only', 'origin', 'main']);
    assert.equal(calls[0].opts.cwd, dir);
    assert.ok(pulled.summary.includes('1 file changed'));

    const up = await runGitPull(dir, { exec: async () => ({ stdout: 'Already up to date.', stderr: '' }) });
    assert.equal(up.ok, true);
    assert.equal(up.changed, false);
    assert.equal(up.upToDate, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runGitPull يتعامل مع غير مستودع Git وغياب git وفشل السحب', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dazai-nogit-'));
  try {
    const notGit = await runGitPull(dir, { exec: async () => { throw new Error('should not be called'); } });
    assert.equal(notGit.ok, false);
    assert.equal(notGit.reason, 'not_git');
    assert.ok(describePull(notGit).includes('مو نسخة Git'));

    const withGit = { checkGitDir: () => true };
    const noGit = await runGitPull('/tmp/x', {
      ...withGit,
      exec: async () => {
        const err = new Error('spawn git ENOENT');
        err.code = 'ENOENT';
        throw err;
      }
    });
    assert.equal(noGit.ok, false);
    assert.equal(noGit.reason, 'no_git');
    assert.ok(describePull(noGit).includes('git مو مثبّت'));

    const failed = await runGitPull('/tmp/x', {
      ...withGit,
      exec: async () => {
        const err = new Error('pull failed');
        err.stderr = 'error: Your local changes would be overwritten by merge';
        throw err;
      }
    });
    assert.equal(failed.ok, false);
    assert.equal(failed.reason, 'pull_failed');
    assert.ok(describePull(failed).includes('تعذّر سحب الكود'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('runNpmInstall يشغّل npm install ويرجع ok حسب رمز الخروج', () => {
  const calls = [];
  const ok = runNpmInstall('/tmp/x', {
    exec: (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      return { status: 0, stderr: '' };
    }
  });
  assert.equal(ok.ok, true);
  assert.equal(calls[0].cmd, 'npm');
  assert.equal(calls[0].args[0], 'install');
  assert.equal(calls[0].opts.cwd, '/tmp/x');
  const bad = runNpmInstall('/tmp/x', { exec: () => ({ status: 1, stderr: 'network error' }) });
  assert.equal(bad.ok, false);
  const threw = runNpmInstall('/tmp/x', {
    exec: () => {
      throw new Error('npm not found');
    }
  });
  assert.equal(threw.ok, false);
  assert.ok(threw.error.includes('npm not found'));
});

test('رسالة فشل .ملصق تذكر npm install عند غياب المكتبة', async () => {
  const cmd = stickerCommands.find((c) => c.id === 'sticker');
  const { ctx, sends } = makeCtx({
    metadata: null,
    extra: {
      quoted: { imageMessage: { mimetype: 'image/jpeg' } },
      downloadMedia: async () => ({ buffer: Buffer.from('img'), tooBig: false }),
      sendSticker: async () => {},
      stickerLibraryLoader: async () => {
        const e = new Error("Cannot find package 'wa-sticker-formatter' imported from /app/src/plugins/stickers.js");
        e.code = 'ERR_MODULE_NOT_FOUND';
        throw e;
      }
    }
  });
  await cmd.run(ctx);
  assert.equal(sends.length, 1);
  assert.ok(sends[0].body.includes('npm install'));
});
