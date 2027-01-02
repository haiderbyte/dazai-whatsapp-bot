/**
 * اختبارات 1.13.2: yt-dlp صار أمرًا واحدًا فقط — «.تحميل <رابط>»:
 * يعرض جودات yt-dlp كأزرار لكل المواقع (يوتيوب، تيك توك، إنستغرام، فيسبوك،
 * تويتر/X، سناب شات، بينترست...)، والاختيار ينزّل ويرسل الملف (≤64MB وإلا رابط)،
 * وإن فشل yt-dlp يرجع لنفس أمر «.تحميل» القديم بمصادره (YukiBot-MD ثم nezuko).
 * أُزيل أمرا «.جودات» و«.يوتيوب» من yt-dlp وبقي «.يوتيوب» القديم من Yuki.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clearFormatCache } from '../src/lib/ytdlp.js';
import { tryYtDlpDownload } from '../src/plugins/ytdlp.js';
import { detectPlatform } from '../src/plugins/yuki-11026.js';
import { buildRegistry } from '../src/commands/index.js';

const MB = 1024 * 1024;
const reg = buildRegistry();
const downloadCmd = reg.findById('download');

function sampleInfo(overrides = {}) {
  return {
    id: 'abc123',
    title: 'فيديو من موقع',
    duration: 45,
    uploader: 'حساب',
    webpage_url: 'https://example.com/v/1',
    formats: [
      { format_id: '22', ext: 'mp4', vcodec: 'avc1', acodec: 'mp4a', height: 720, filesize: 12 * MB, tbr: 1000 },
      { format_id: '18', ext: 'mp4', vcodec: 'avc1', acodec: 'mp4a', height: 360, filesize: 4 * MB, tbr: 400 },
      { format_id: '140', ext: 'm4a', vcodec: 'none', acodec: 'mp4a', abr: 128, filesize: 2 * MB }
    ],
    ...overrides
  };
}

function fakeExec({ info = sampleInfo(), failInfo = null, downloaded = 'VIDEO_FROM_YTDLP' } = {}) {
  const calls = [];
  const impl = (bin, args, opts, cb) => {
    calls.push({ bin, args: [...args], opts });
    if (args[0] === '-version') {
      cb(Object.assign(new Error('spawn ffmpeg ENOENT'), { code: 'ENOENT' }));
      return;
    }
    if (args.includes('-J')) {
      if (failInfo) {
        cb(Object.assign(new Error('yt-dlp failed'), { code: 1 }), '', failInfo);
        return;
      }
      cb(null, JSON.stringify(info), '');
      return;
    }
    if (args.includes('-o')) {
      const template = args[args.indexOf('-o') + 1];
      const fIdx = args.indexOf('-f');
      const formatId = fIdx >= 0 ? String(args[fIdx + 1]) : '';
      const ext = formatId === '140' ? 'm4a' : 'mp4';
      fs.writeFile(template.replace('%(ext)s', ext), Buffer.from(downloaded)).then(
        () => cb(null, '', ''),
        (e) => cb(e)
      );
      return;
    }
    cb(null, '', '');
  };
  return { impl, calls };
}

function makeCtx({ rest = '', ytdlpDeps = {}, fetchImpl } = {}) {
  const calls = { replies: [], videos: [], audios: [], buttons: [], outbound: [] };
  const ctx = {
    cfg: { botName: 'دزاري' },
    jid: '123@s.whatsapp.net',
    sender: '967771111111@s.whatsapp.net',
    msg: { key: { id: 'm1' } },
    rest,
    args: rest ? rest.split(/\s+/).filter(Boolean) : [],
    env: { YTDLP_PATH: process.execPath },
    fetchImpl,
    ytdlpDeps,
    logger: { warn() {}, debug() {}, error() {} },
    outbound: {
      typing: async () => {},
      send: async (jid, content, opts) => {
        calls.outbound.push({ jid, content, opts });
        if (content.video) calls.videos.push(content);
        if (content.audio) calls.audios.push(content);
        return { key: { id: 'sent' } };
      }
    },
    reply: async (text) => {
      calls.replies.push(String(text));
      return { key: { id: 'r' } };
    },
    replyButtons: async (spec) => {
      calls.buttons.push(spec);
      return { key: { id: 'b' } };
    },
    sendVideo: async (buffer, caption, mimetype) => {
      calls.videos.push({ buffer, caption, mimetype });
    },
    sendAudio: async (buffer, mimetype) => {
      calls.audios.push({ buffer, mimetype });
    }
  };
  return { ctx, calls };
}

const SITE_LINKS = [
  ['يوتيوب', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'],
  ['تيك توك', 'https://www.tiktok.com/@user/video/1234567890'],
  ['إنستغرام', 'https://www.instagram.com/reel/Cxyz123/'],
  ['فيسبوك', 'https://www.facebook.com/watch/?v=123456789'],
  ['تويتر/X', 'https://x.com/user/status/123456789'],
  ['سناب شات', 'https://www.snapchat.com/spotlight/abc123'],
  ['بينترست', 'https://www.pinterest.com/pin/123456789/']
];

test('1.13.1: detectPlatform يعرف سناب شات وتويتر/X وباقي المنصات', () => {
  assert.equal(detectPlatform('https://www.snapchat.com/spotlight/abc123'), 'snapchat');
  assert.equal(detectPlatform('https://x.com/user/status/123'), 'twitter');
  assert.equal(detectPlatform('https://www.youtube.com/watch?v=x'), 'youtube');
  assert.equal(detectPlatform('https://www.tiktok.com/@a/video/1'), 'tiktok');
  assert.equal(detectPlatform('https://www.instagram.com/reel/x/'), 'instagram');
  assert.equal(detectPlatform('https://www.facebook.com/watch/?v=1'), 'facebook');
  assert.equal(detectPlatform('https://www.pinterest.com/pin/1/'), 'pinterest');
});

test('1.13.2: .تحميل <رابط> يعرض جودات yt-dlp كأزرار لكل المواقع قبل أي مصدر قديم', async () => {
  assert.ok(downloadCmd, 'أمر .تحميل موجود');
  for (const [label, link] of SITE_LINKS) {
    clearFormatCache();
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ytdlp-1132-'));
    const { impl } = fakeExec({ info: sampleInfo({ webpage_url: link }) });
    let oldSourceCalled = false;
    const fetchImpl = async () => {
      oldSourceCalled = true;
      return { ok: false, status: 500, json: async () => ({}) };
    };
    try {
      const { ctx, calls } = makeCtx({ rest: link, ytdlpDeps: { execFileImpl: impl, tmpRoot, fetchImpl } });
      await downloadCmd.run(ctx);
      assert.equal(calls.buttons.length, 1, `${label}: لازم يرسل قائمة جودات`);
      assert.equal(calls.buttons[0].buttons.length, 3, label);
      assert.match(calls.buttons[0].buttons[0].id, /^ytfmt:[a-f0-9]{8}:0$/, label);
      assert.equal(calls.videos.length, 0, `${label}: ما ينزّل قبل ما يختار المستخدم`);
      assert.equal(oldSourceCalled, false, `${label}: ما لازم يرجع للمصدر القديم بعد نجاح yt-dlp`);
      assert.equal(calls.replies.length, 0, label);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  }
});

test('1.13.2: اختيار الجودة من أزرار .تحميل ينزّل ويرسل الفيديو ثم ينظّف المؤقت', async () => {
  clearFormatCache();
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ytdlp-1132-'));
  const { impl } = fakeExec({ downloaded: 'OK_BYTES' });
  try {
    const link = 'https://www.tiktok.com/@user/video/1234567890';
    const { ctx, calls } = makeCtx({ rest: link, ytdlpDeps: { execFileImpl: impl, tmpRoot } });
    await downloadCmd.run(ctx);
    const id = calls.buttons[0].buttons[0].id;
    const [, token, index] = id.split(':');
    const { ctx: pickCtx, calls: pickCalls } = makeCtx({
      rest: `${token} ${index}`,
      ytdlpDeps: { execFileImpl: impl, tmpRoot }
    });
    await downloadCmd.run(pickCtx);
    assert.equal(pickCalls.videos.length, 1);
    assert.equal(pickCalls.videos[0].buffer.toString(), 'OK_BYTES');
    assert.equal(pickCalls.replies.length, 0);
    assert.deepEqual(await fs.readdir(tmpRoot), [], 'المؤقت ينحذف');
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('1.13.2: .تحميل صوت <رابط> يعرض جودات الصوت فقط (m4a) لأي موقع', async () => {
  clearFormatCache();
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ytdlp-1132-'));
  const { impl } = fakeExec();
  try {
    const link = 'https://www.tiktok.com/@user/video/1234567890';
    const { ctx, calls } = makeCtx({ rest: `صوت ${link}`, ytdlpDeps: { execFileImpl: impl, tmpRoot } });
    await downloadCmd.run(ctx);
    assert.equal(calls.buttons.length, 1);
    assert.equal(calls.buttons[0].buttons.length, 1, 'خيار صوت واحد فقط');
    assert.match(calls.buttons[0].buttons[0].text, /صوت/);
    assert.equal(calls.videos.length, 0);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('1.13.2: .تحميل يرجع للمصادر القديمة عند فشل yt-dlp', async () => {
  clearFormatCache();
  const { impl } = fakeExec({ failInfo: 'ERROR: Unsupported URL' });
  let fetchCalls = 0;
  const fetchImpl = async () => {
    fetchCalls += 1;
    return { ok: false, status: 503, json: async () => ({ status: false }) };
  };
  const link = 'https://www.tiktok.com/@user/video/1234567890';
  const { ctx, calls } = makeCtx({
    rest: link,
    fetchImpl,
    ytdlpDeps: { execFileImpl: impl, fetchImpl }
  });
  await downloadCmd.run(ctx);
  assert.equal(calls.videos.length, 0);
  assert.equal(calls.buttons.length, 0);
  assert.ok(fetchCalls > 0, 'المصدر القديم جُرّب بعد فشل yt-dlp');
  assert.ok(calls.replies.length >= 1);
});

test('1.13.1: tryYtDlpDownload يرد برابط للجودة الأكبر من 64MB ويعيد handled', async () => {
  clearFormatCache();
  const big = sampleInfo();
  big.formats = [{ format_id: '22', ext: 'mp4', vcodec: 'avc1', acodec: 'mp4a', height: 720, filesize: 70 * MB }];
  const { impl } = fakeExec({ info: big });
  const { ctx, calls } = makeCtx({
    ytdlpDeps: { execFileImpl: impl, tmpRoot: os.tmpdir() }
  });
  const res = await tryYtDlpDownload(ctx, { link: 'https://www.instagram.com/reel/Cxyz123/' });
  assert.equal(res.handled, true);
  assert.equal(res.sent, false);
  assert.match(calls.replies[0], /أكبر من 64/);
  assert.equal(calls.videos.length, 0);
});

test('1.13.2: .جودات أُزيلت من السجل وبقي .تحميل واحد و.يوتيوب القديم', () => {
  assert.equal(downloadCmd.id, 'download');
  assert.equal(downloadCmd.name, 'تحميل');
  assert.equal(reg.list.filter((c) => c.id === 'download').length, 1);
  assert.equal(reg.findById('ytQualities'), null);
  assert.equal(reg.findByName('جودات'), null);
  assert.equal(reg.findByName('جوده'), null);
  const yt = reg.findByName('يوتيوب');
  assert.ok(yt, '.يوتيوب القديم من Yuki موجود');
  assert.equal(yt.id === 'download', false);
  // لا يوجد أمران بنفس اسم .يوتيوب
  assert.equal(reg.list.filter((c) => String(c.name) === 'يوتيوب').length, 1);
});
