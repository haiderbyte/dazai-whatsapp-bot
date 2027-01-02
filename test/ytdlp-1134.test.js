/**
 * اختبارات 1.13.4:
 *  - ytdlpExtraArgsFor: --js-runtimes node + --remote-components ejs:github عندما تدعمها النسخة.
 *  - resolveYtDlp: يتحقق أن الأداة تشتغل فعلًا، وإذا فشلت يجرب إعادة تنزيل ثم musl ثم zipapp بايثون.
 *  - youtubei.js: بديل يوتيوب بلا باينري (getYoutubeJsMedia + tryYoutubeJsFallback).
 *  - .تحميل: عند فشل yt-dlp في رابط يوتيوب يستخدم youtubei.js، وللمالك تظهر رسالة تشخيص.
 *  - زر ytfmt في handler.js يحوّل لأمر «تحميل» (كان يحوّل لأمر «جودات» المحذوف).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  clearFormatCache,
  clearYtDlpCaches,
  resolveYtDlp,
  ytdlpExtraArgsFor,
  ytdlpPaths
} from '../src/lib/ytdlp.js';
import { getYoutubeJsMedia, isYoutubeLink, youtubeVideoId } from '../src/lib/youtube-js.js';
import { buildYtdlpCommands, tryYoutubeJsFallback } from '../src/plugins/ytdlp.js';

function fakeInnertube({ url = 'https://rr1.googlevideo.com/videoplayback?itag=18', quality = '360p', audioUrl = 'https://rr1.googlevideo.com/videoplayback?itag=140' } = {}) {
  const calls = { create: 0, basic: [], choose: [] };
  const Innertube = {
    create: async (cfg) => {
      calls.create += 1;
      calls.cfg = cfg;
      return {
        session: { player: { tag: 'player' } },
        getBasicInfo: async (id) => {
          calls.basic.push(id);
          return {
            basic_info: { title: 'أغنية تجربة', author: 'قناة تجربة', duration: 65 },
            chooseFormat: (opt) => {
              calls.choose.push(opt);
              if (opt.type === 'video+audio') {
                return {
                  itag: 18,
                  quality_label: quality,
                  decipher: async (player) => {
                    assert.deepEqual(player, { tag: 'player' });
                    return url;
                  }
                };
              }
              if (opt.type === 'audio') {
                return {
                  itag: 140,
                  quality_label: '128kbps',
                  decipher: async () => audioUrl
                };
              }
              return null;
            }
          };
        }
      };
    }
  };
  return { mod: { Innertube }, calls };
}

test('1.13.4: ytdlpExtraArgsFor يعطي node runtime ومكوّن ejs عندما تدعمها النسخة', () => {
  const args = ytdlpExtraArgsFor({ jsRuntime: true, remoteComponents: true });
  assert.equal(args[0], '--js-runtimes');
  assert.match(args[1], /^node:/);
  assert.ok(args.includes('--remote-components'));
  assert.equal(args[args.indexOf('--remote-components') + 1], 'ejs:github');
  assert.deepEqual(ytdlpExtraArgsFor({ jsRuntime: false, remoteComponents: false }), []);
});

test('1.13.4: resolveYtDlp يستخدم YTDLP_PATH إن كان شغّالًا ويتحقق بـ--version', async () => {
  clearYtDlpCaches();
  const calls = [];
  const impl = (bin, args, opts, cb) => {
    calls.push({ bin, args: [...args] });
    if (args[0] === '--version') {
      cb(null, '2026.12.12\n', '');
      return;
    }
    cb(null, '', '');
  };
  const runner = await resolveYtDlp({ baseDir: os.tmpdir(), env: { YTDLP_PATH: process.execPath }, execFileImpl: impl, platform: 'linux', arch: 'x64' });
  assert.equal(runner.binPath, process.execPath);
  assert.equal(runner.source, 'env');
  assert.equal(runner.version, '2026.12.12');
  assert.ok(calls.some((c) => c.args[0] === '--version'));
});

test('1.13.4: resolveYtDlp يجرب zipapp مع python3 عندما تفشل النسخة الرسمية', async () => {
  clearYtDlpCaches();
  const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ytdlp-rescue-'));
  const blob = Buffer.alloc(150 * 1024, 1);
  const fetched = [];
  const fetchImpl = async (url) => {
    fetched.push(String(url));
    return {
      ok: true,
      status: 200,
      arrayBuffer: async () => blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength)
    };
  };
  const impl = (bin, args, opts, cb) => {
    // python3 --version (للبحث عن بايثون) و python3 yt-dlp.pyz --version (للتحقق)
    if ((bin === 'python3' || bin === 'python') && args.length === 1 && args[0] === '--version') {
      cb(null, 'Python 3.11.4', '');
      return;
    }
    if (bin === 'python3' && args.length === 2 && /yt-dlp\.pyz$/.test(args[0]) && args[1] === '--version') {
      cb(null, '2026.12.12', '');
      return;
    }
    if (args.includes('--help')) {
      cb(null, '', '');
      return;
    }
    // binaries الملفات الوهمية لا تُنفَّذ
    cb(Object.assign(new Error('spawn failed'), { code: 1 }), '', 'cannot execute binary file: Exec format error');
  };
  try {
    const runner = await resolveYtDlp({ baseDir, env: {}, fetchImpl, execFileImpl: impl, platform: 'linux', arch: 'x64' });
    assert.equal(runner.source, 'zipapp');
    assert.equal(runner.binPath, 'python3');
    assert.equal(runner.prefixArgs.length, 1);
    assert.ok(runner.prefixArgs[0].endsWith(path.join('bin', 'yt-dlp.pyz')));
    assert.equal(runner.version, '2026.12.12');
    assert.ok(fetched.some((u) => /yt-dlp_musllinux$/.test(u)), 'جرّب نسخة musl');
    assert.ok(fetched.some((u) => /releases\/latest\/download\/yt-dlp$/.test(u)), 'نزّل zipapp');
    const paths = ytdlpPaths({ baseDir, platform: 'linux', arch: 'x64' });
    assert.ok(paths.tmpDir.endsWith(path.join('tmp', 'ytdlp')));
  } finally {
    await fs.rm(baseDir, { recursive: true, force: true });
    clearYtDlpCaches();
  }
});

test('1.13.4: youtubeVideoId وisYoutubeLink', () => {
  assert.equal(youtubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=10'), 'dQw4w9WgXcQ');
  assert.equal(youtubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeVideoId('https://www.tiktok.com/@a/video/1'), null);
  assert.equal(isYoutubeLink('https://youtu.be/dQw4w9WgXcQ'), true);
  assert.equal(isYoutubeLink('https://www.tiktok.com/@a/video/1'), false);
});

test('1.13.4: getYoutubeJsMedia يجيب أفضل جودة بملف واحد عبر youtubei.js (فيديو وصوت)', async () => {
  const video = fakeInnertube();
  const media = await getYoutubeJsMedia('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { loadInnertube: async () => video.mod });
  assert.equal(media.kind, 'video');
  assert.equal(media.title, 'أغنية تجربة');
  assert.equal(media.author, 'قناة تجربة');
  assert.equal(media.duration, 65);
  assert.equal(media.quality, '360p');
  assert.equal(media.itag, 18);
  assert.match(media.url, /googlevideo\.com\/videoplayback/);
  assert.equal(video.calls.create, 1);
  assert.deepEqual(video.calls.basic, ['dQw4w9WgXcQ']);
  assert.equal(video.calls.choose[0].type, 'video+audio');
  assert.equal(video.calls.cfg.retrieve_player, true);

  const audioFake = fakeInnertube();
  const audio = await getYoutubeJsMedia('https://youtu.be/dQw4w9WgXcQ', { audio: true, loadInnertube: async () => audioFake.mod });
  assert.equal(audio.kind, 'audio');
  assert.equal(audio.itag, 140);
  assert.match(audio.url, /itag=140/);
  assert.equal(audioFake.calls.choose[0].type, 'audio');
});

test('1.13.4: getYoutubeJsMedia يرمي js_unavailable إذا لم تُثبَّت المكتبة', async () => {
  await assert.rejects(
    () => getYoutubeJsMedia('https://youtu.be/dQw4w9WgXcQ', { loadInnertube: async () => { throw new Error('Cannot find package youtubei.js'); } }),
    (err) => err.code === 'js_unavailable'
  );
  await assert.rejects(
    () => getYoutubeJsMedia('https://www.tiktok.com/@a/video/1', { loadInnertube: async () => fakeInnertube().mod }),
    (err) => err.code === 'unsupported'
  );
});

function makeCtx({ rest = '', ytdlpDeps = {}, isOwner = false } = {}) {
  const calls = { replies: [], outbound: [], videos: [], audios: [] };
  const ctx = {
    cfg: { botName: 'دزاري' },
    jid: '123@s.whatsapp.net',
    msg: { key: { id: 'm1' } },
    env: { YTDLP_PATH: process.execPath },
    isOwner,
    rest,
    args: rest ? rest.split(/\s+/).filter(Boolean) : [],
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
    replyButtons: async () => ({ key: { id: 'b' } })
  };
  return { ctx, calls };
}

test('1.13.4: tryYoutubeJsFallback يرسل رابط الفيديو/الصوت عبر outbound', async () => {
  const fake = fakeInnertube();
  const { ctx, calls } = makeCtx({ ytdlpDeps: { loadInnertube: async () => fake.mod } });
  const res = await tryYoutubeJsFallback(ctx, { link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
  assert.equal(res.sent, true);
  assert.equal(calls.videos.length, 1);
  assert.match(calls.videos[0].video.url, /googlevideo\.com/);
  assert.match(calls.videos[0].caption, /أغنية تجربة/);
  assert.match(calls.videos[0].caption, /360p/);

  const audioFake = fakeInnertube();
  const { ctx: ctx2, calls: calls2 } = makeCtx({ ytdlpDeps: { loadInnertube: async () => audioFake.mod } });
  const res2 = await tryYoutubeJsFallback(ctx2, { link: 'https://youtu.be/dQw4w9WgXcQ', audio: true });
  assert.equal(res2.sent, true);
  assert.equal(calls2.audios.length, 1);
  assert.match(calls2.audios[0].audio.url, /itag=140/);
});

test('1.13.4: .تحميل في يوتيوب: لو فشل yt-dlp يستخدم youtubei.js ولا يرجع للمصادر القديمة', async () => {
  clearFormatCache();
  clearYtDlpCaches();
  let fallbackCalled = false;
  const fallbackCmd = { id: 'download', name: 'تحميل', run: async () => { fallbackCalled = true; return null; } };
  const [cmd] = buildYtdlpCommands(fallbackCmd);
  const impl = (bin, args, opts, cb) => {
    if (args.includes('-J')) {
      cb(Object.assign(new Error('yt-dlp failed'), { code: 1 }), '', 'ERROR: Sign in to confirm you’re not a bot');
      return;
    }
    cb(null, '', '');
  };
  const fake = fakeInnertube();
  const { ctx, calls } = makeCtx({
    rest: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    isOwner: true,
    ytdlpDeps: { execFileImpl: impl, loadInnertube: async () => fake.mod }
  });
  await cmd.run(ctx);
  assert.equal(calls.videos.length, 1, 'youtubei.js أرسل الفيديو');
  assert.equal(fallbackCalled, false, 'ما رجع للمصادر القديمة');
  assert.equal(calls.replies.length, 1, 'رسالة تشخيص للمالك');
  assert.match(calls.replies[0], /yt-dlp:/);
  assert.match(calls.replies[0], /restricted|Sign in/);
});

test('1.13.4: زر ytfmt في handler.js يحوّل لأمر «تحميل» لا «جودات»', async () => {
  const src = await fs.readFile(new URL('../src/handler.js', import.meta.url), 'utf8');
  const idx = src.indexOf("interactionId.startsWith('ytfmt:')");
  assert.ok(idx > 0, 'مسار ytfmt موجود');
  const block = src.slice(idx, idx + 520);
  assert.ok(block.includes("rawName: 'تحميل'"), 'يحوّل لأمر تحميل');
  assert.ok(!block.includes("rawName: 'جودات'"), 'ما يحوّل لأمر جودات المحذوف');
});
