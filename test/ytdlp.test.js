/**
 * اختبارات 1.13.0: دعم yt-dlp — تنزيل الأداة أول مرة إلى bin/ مع chmod +x،
 * اختيار الجودات (ملف واحد mp4 ≤720p + صوت m4a)، أزرار .جودات وتنزيل الاختيار،
 * حد 64MB، تنظيف المؤقت، و.يوتيوب مع الرجوع للمصادر القديمة عند الفشل.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  YTDLP_MAX_SEND_BYTES,
  classifyYtDlpError,
  clearFormatCache,
  downloadFormat,
  ensureYtDlp,
  formatBytes,
  formatDuration,
  formatEntryLabel,
  getFormatSelection,
  hasFfmpeg,
  pickFormats,
  storeFormatSelection,
  ytdlpAssetName,
  ytdlpDownloadUrl,
  ytdlpErrorMessage,
  ytdlpPaths
} from '../src/lib/ytdlp.js';
import { extractUrl, runQualities, runYoutube, wantsAudioOnly, ytdlpCommands, YTDLP_NAMES } from '../src/plugins/ytdlp.js';

const MB = 1024 * 1024;

function sampleInfo(overrides = {}) {
  return {
    id: 'dQw4w9WgXcQ',
    title: 'تجربة يوتيوب',
    duration: 65,
    uploader: 'قناة تجريبية',
    webpage_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    formats: [
      { format_id: '18', ext: 'mp4', vcodec: 'avc1', acodec: 'mp4a', height: 360, filesize: 5 * MB, tbr: 500 },
      { format_id: '22', ext: 'mp4', vcodec: 'avc1', acodec: 'mp4a', height: 720, filesize: 20 * MB, tbr: 1200 },
      { format_id: '137', ext: 'mp4', vcodec: 'avc1', acodec: 'none', height: 1080, filesize: 50 * MB },
      { format_id: '140', ext: 'm4a', vcodec: 'none', acodec: 'mp4a', abr: 128, filesize: 3 * MB },
      { format_id: '251', ext: 'webm', vcodec: 'none', acodec: 'opus', abr: 160, filesize: 2.5 * MB },
      { format_id: 'sb0', ext: 'mhtml', protocol: 'mhtml', vcodec: 'none', acodec: 'none', format_note: 'storyboard' }
    ],
    ...overrides
  };
}

/** execFile وهمي: -J يرجع معلومات، -o يكتب ملفًا مؤقتًا، ffmpeg يفشل (غير متاح) */
function fakeExec({ info = sampleInfo(), failInfo = null, failDownload = null, downloaded = 'FAKE_VIDEO_BYTES', onArgs } = {}) {
  const calls = [];
  const impl = (bin, args, opts, cb) => {
    calls.push({ bin, args: [...args], opts });
    if (onArgs) onArgs(args);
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
      if (failDownload) {
        cb(Object.assign(new Error('download failed'), { code: 1 }), '', failDownload);
        return;
      }
      const outIdx = args.indexOf('-o');
      const template = args[outIdx + 1];
      const fIdx = args.indexOf('-f');
      const formatId = fIdx >= 0 ? String(args[fIdx + 1]) : '';
      const ext = formatId === '140' ? 'm4a' : 'mp4';
      const target = template.replace('%(ext)s', ext);
      fs.writeFile(target, Buffer.from(downloaded)).then(() => cb(null, '', ''), (e) => cb(e));
      return;
    }
    cb(null, '', '');
  };
  return { impl, calls };
}

function makeCtx({ rest = '', ytdlpDeps = {}, env } = {}) {
  const calls = { replies: [], buttons: [], videos: [], audios: [], docs: [], outbound: [] };
  const ctx = {
    cfg: { botName: 'دزاري' },
    jid: '123@s.whatsapp.net',
    sender: '967771111111@s.whatsapp.net',
    msg: { key: { id: 'm1' } },
    rest,
    args: rest ? rest.split(/\s+/).filter(Boolean) : [],
    env: env || { YTDLP_PATH: process.execPath },
    ytdlpDeps,
    logger: { warn() {}, debug() {}, error() {} },
    outbound: {
      typing: async () => {},
      send: async (jid, content, opts) => {
        calls.outbound.push({ jid, content, opts });
        if (content.document) calls.docs.push(content);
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

test('1.13.0: اسم ورابط ملف yt-dlp حسب النظام (Linux x64 من إصدارات GitHub الرسمية)', () => {
  assert.equal(ytdlpAssetName('linux', 'x64'), 'yt-dlp_linux');
  assert.equal(ytdlpAssetName('linux', 'arm64'), 'yt-dlp_linux_aarch64');
  assert.equal(ytdlpAssetName('win32', 'x64'), 'yt-dlp.exe');
  assert.equal(ytdlpAssetName('darwin', 'arm64'), 'yt-dlp_macos');
  assert.equal(ytdlpDownloadUrl('linux', 'x64'), 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux');
  const paths = ytdlpPaths({ baseDir: '/app', platform: 'linux' });
  assert.equal(paths.binPath, path.join('/app', 'bin', 'yt-dlp'));
});

test('1.13.0: ensureYtDlp ينزّل الأداة أول مرة إلى bin/ ويجعلها قابلة للتنفيذ ثم يعيد استخدامها', async () => {
  const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ytdlp-test-'));
  try {
    const blob = Buffer.alloc(150 * 1024, 1);
    let fetches = 0;
    const fetchImpl = async (url) => {
      fetches += 1;
      assert.match(String(url), /releases\/latest\/download\/yt-dlp_linux$/);
      return { ok: true, status: 200, arrayBuffer: async () => blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength) };
    };
    const first = await ensureYtDlp({ baseDir, env: {}, fetchImpl, platform: 'linux', arch: 'x64' });
    assert.equal(first.installed, true);
    assert.equal(first.bytes, blob.length);
    const st = await fs.stat(first.binPath);
    assert.equal(st.size, blob.length);
    assert.ok((st.mode & 0o111) !== 0, 'الملف لازم يكون قابلًا للتنفيذ');
    const second = await ensureYtDlp({ baseDir, env: {}, fetchImpl, platform: 'linux', arch: 'x64' });
    assert.equal(second.installed, false);
    assert.equal(second.source, 'bin');
    assert.equal(fetches, 1);
  } finally {
    await fs.rm(baseDir, { recursive: true, force: true });
  }
});

test('1.13.0: pickFormats يختار فيديو بملف واحد mp4 حتى 720p وصوت m4a بلا دمج', () => {
  const entries = pickFormats(sampleInfo(), { ffmpegAvailable: false });
  const labels = entries.map((e) => e.label);
  assert.deepEqual(labels, ['720p', '360p', 'صوت m4a']);
  const video = entries.find((e) => e.kind === 'video');
  assert.equal(video.formatId, '22');
  assert.equal(video.ext, 'mp4');
  assert.equal(video.filesize, 20 * MB);
  const audio = entries.find((e) => e.kind === 'audio');
  assert.equal(audio.formatId, '140');
  assert.equal(audio.ext, 'm4a');
  assert.ok(!entries.some((e) => e.merged), 'لا نضيف خيار دمج بلا ffmpeg');
});

test('1.13.0: pickFormats يضيف خيار أفضل جودة مدموج فقط عند غياب ملفات مفردة وتوفر ffmpeg', () => {
  const dashOnly = sampleInfo({
    formats: [
      { format_id: '137', ext: 'mp4', vcodec: 'avc1', acodec: 'none', height: 1080 },
      { format_id: '140', ext: 'm4a', vcodec: 'none', acodec: 'mp4a', abr: 128 }
    ]
  });
  const without = pickFormats(dashOnly, { ffmpegAvailable: false });
  assert.ok(!without.some((e) => e.merged));
  const withFfmpeg = pickFormats(dashOnly, { ffmpegAvailable: true });
  const merged = withFfmpeg.find((e) => e.merged);
  assert.ok(merged);
  assert.match(merged.formatId, /bestvideo/);
});

test('1.13.0: formatBytes و formatDuration و formatEntryLabel', () => {
  assert.equal(formatBytes(20 * MB), '20.0 MB');
  assert.equal(formatBytes(0), '');
  assert.equal(formatDuration(65), '1:05');
  assert.equal(formatDuration(3725), '1:02:05');
  const label = formatEntryLabel({ label: '720p', filesize: 20 * MB, approxSize: false });
  assert.ok(label.includes('720p') && label.includes('MB'));
  assert.ok(label.length <= 24);
  const approx = formatEntryLabel({ label: 'صوت m4a', filesize: 3 * MB, approxSize: true });
  assert.ok(approx.includes('~'));
});

test('1.13.0: تصنيف أخطاء yt-dlp ورسائلها عربية واضحة', () => {
  assert.equal(classifyYtDlpError('ERROR: Private video. Sign in'), 'private');
  assert.equal(classifyYtDlpError('ERROR: Video unavailable'), 'unavailable');
  assert.equal(classifyYtDlpError('ERROR: Requested format is not available'), 'format_unavailable');
  assert.equal(classifyYtDlpError('ERROR: File is larger than max-filesize'), 'too_big');
  assert.equal(classifyYtDlpError('ERROR: ffmpeg not found'), 'ffmpeg_missing');
  assert.equal(classifyYtDlpError('ERROR: Unsupported URL'), 'unsupported');
  assert.equal(classifyYtDlpError('ERROR: HTTP Error 403'), 'forbidden');
  assert.match(ytdlpErrorMessage('timeout'), /تأخر/);
  assert.match(ytdlpErrorMessage('install_failed'), /yt-dlp/);
  assert.match(ytdlpErrorMessage({ code: 'too_big' }), /64/);
  assert.match(ytdlpErrorMessage({ code: 'unavailable' }), /غير متاح/);
});

test('1.13.0: storeFormatSelection/getFormatSelection يحفظان الجودات برمز وينتهيان بعد المدة', () => {
  clearFormatCache();
  const token = storeFormatSelection({ url: 'https://youtu.be/x', title: 't', formats: [{ label: '720p' }] });
  assert.match(token, /^[a-f0-9]{8}$/);
  const hit = getFormatSelection(token, Date.now());
  assert.equal(hit.title, 't');
  assert.equal(getFormatSelection(token, Date.now() + 16 * 60 * 1000), null);
  assert.equal(getFormatSelection('deadbeef'), null);
});

test('1.13.0: downloadFormat ينزّل إلى مجلد مؤقت ثم ينظّفه بعد القراءة', async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ytdlp-tmp-'));
  const { impl, calls } = fakeExec({ downloaded: 'VIDEO_BYTES_123' });
  try {
    const file = await downloadFormat({
      binPath: '/fake/yt-dlp',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      formatId: '22',
      env: {},
      execFileImpl: impl,
      tmpRoot
    });
    assert.equal(file.buffer.toString(), 'VIDEO_BYTES_123');
    assert.equal(file.ext, 'mp4');
    assert.equal(file.bytes, 'VIDEO_BYTES_123'.length);
    const dlArgs = calls.find((c) => c.args.includes('-o')).args;
    assert.ok(dlArgs.includes('--max-filesize'));
    assert.ok(dlArgs.includes('--no-playlist'));
    assert.equal(dlArgs[dlArgs.indexOf('-f') + 1], '22');
    // المجلد المؤقت لازم يكون انحذف
    assert.deepEqual(await fs.readdir(tmpRoot), []);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('1.13.0: downloadFormat يحول خطأ تجاوز الحجم إلى too_big', async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ytdlp-tmp-'));
  const { impl } = fakeExec({ failDownload: 'ERROR: File is larger than max-filesize' });
  try {
    await assert.rejects(
      () =>
        downloadFormat({
          binPath: '/fake/yt-dlp',
          url: 'https://youtu.be/x',
          formatId: '22',
          env: {},
          execFileImpl: impl,
          tmpRoot
        }),
      (err) => err.code === 'too_big'
    );
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('1.13.0: .جودات يعرض الجودات كأزرار ytfmt:token:index', async () => {
  clearFormatCache();
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ytdlp-tmp-'));
  const { impl } = fakeExec();
  try {
    const { ctx, calls } = makeCtx({
      rest: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      ytdlpDeps: { execFileImpl: impl, tmpRoot }
    });
    await runQualities(ctx);
    assert.equal(calls.buttons.length, 1);
    const spec = calls.buttons[0];
    assert.equal(spec.buttons.length, 3);
    assert.match(spec.buttons[0].id, /^ytfmt:[a-f0-9]{8}:0$/);
    assert.ok(spec.body.includes('تجربة يوتيوب'));
    assert.ok(spec.body.includes('1:05'));
    assert.equal(calls.replies.length, 0);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('1.13.0: اختيار جودة من أزرار .جودات ينزّل ويرسل الفيديو ويعرض الحجم', async () => {
  clearFormatCache();
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ytdlp-tmp-'));
  const token = storeFormatSelection({
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'تجربة يوتيوب',
    webpageUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    formats: [
      { kind: 'video', label: '720p', formatId: '22', ext: 'mp4', filesize: 20 * MB, approxSize: false },
      { kind: 'audio', label: 'صوت m4a', formatId: '140', ext: 'm4a', filesize: 3 * MB, approxSize: false }
    ]
  });
  const { impl } = fakeExec({ downloaded: 'CHOSEN_VIDEO' });
  try {
    const { ctx, calls } = makeCtx({ rest: `${token} 0`, ytdlpDeps: { execFileImpl: impl, tmpRoot } });
    await runQualities(ctx);
    assert.equal(calls.videos.length, 1);
    assert.equal(calls.videos[0].buffer.toString(), 'CHOSEN_VIDEO');
    assert.match(calls.videos[0].caption, /تجربة يوتيوب/);
    assert.match(calls.videos[0].caption, /720p/);
    assert.match(calls.videos[0].caption, /20.0 MB/);
    assert.equal(calls.replies.length, 0);
    assert.deepEqual(await fs.readdir(tmpRoot), []);

    // اختيار الصوت m4a يرسل صوتًا
    const { ctx: ctx2, calls: calls2 } = makeCtx({ rest: `${token} 1`, ytdlpDeps: { execFileImpl: impl, tmpRoot } });
    await runQualities(ctx2);
    assert.equal(calls2.audios.length, 1);
    assert.equal(calls2.audios[0].mimetype, 'audio/mp4');
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('1.13.0: الجودة الأكبر من 64MB تُرد برابط بدل التنزيل', async () => {
  clearFormatCache();
  const token = storeFormatSelection({
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'كبير',
    webpageUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    formats: [{ kind: 'video', label: '720p', formatId: '22', ext: 'mp4', filesize: YTDLP_MAX_SEND_BYTES + 1 }]
  });
  const { impl, calls: execCalls } = fakeExec();
  const { ctx, calls } = makeCtx({ rest: `${token} 0`, ytdlpDeps: { execFileImpl: impl } });
  await runQualities(ctx);
  assert.equal(calls.replies.length, 1);
  assert.match(calls.replies[0], /أكبر من 64/);
  assert.match(calls.replies[0], /youtube\.com\/watch/);
  assert.equal(calls.videos.length, 0);
  assert.equal(execCalls.length, 0);
});

test('1.13.0: .يوتيوب يستخدم yt-dlp أولًا ويرسل الفيديو', async () => {
  clearFormatCache();
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ytdlp-tmp-'));
  const { impl } = fakeExec({ downloaded: 'YTDLP_VIDEO' });
  try {
    const { ctx, calls } = makeCtx({
      rest: 'https://youtu.be/dQw4w9WgXcQ',
      ytdlpDeps: { execFileImpl: impl, tmpRoot }
    });
    await runYoutube(ctx);
    assert.equal(calls.videos.length, 1);
    assert.equal(calls.videos[0].buffer.toString(), 'YTDLP_VIDEO');
    assert.match(calls.videos[0].caption, /720p/);
    assert.equal(calls.replies.length, 0);
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('1.13.0: .يوتيوب صوت يختار m4a ويرسل صوتًا', async () => {
  clearFormatCache();
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ytdlp-tmp-'));
  const { impl, calls: execCalls } = fakeExec({ downloaded: 'AUDIO_M4A' });
  try {
    const { ctx, calls } = makeCtx({
      rest: 'صوت https://youtu.be/dQw4w9WgXcQ',
      ytdlpDeps: { execFileImpl: impl, tmpRoot }
    });
    await runYoutube(ctx);
    assert.equal(calls.audios.length, 1);
    assert.equal(calls.audios[0].mimetype, 'audio/mp4');
    const dl = execCalls.find((c) => c.args.includes('-o'));
    assert.equal(dl.args[dl.args.indexOf('-f') + 1], '140');
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('1.13.0: .يوتيوب يرجع للمصدر القديم (oceansaver) عند فشل yt-dlp', async () => {
  clearFormatCache();
  const { impl } = fakeExec({ failInfo: 'ERROR: Video unavailable' });
  const fetchUrls = [];
  const fetchImpl = async (url) => {
    fetchUrls.push(String(url));
    if (String(url).includes('ajax/download.php')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, id: 'job1', title: 'من المصدر القديم' })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ success: true, progress: 1000, download_url: 'https://cdn.example/v.mp4' })
    };
  };
  const { ctx, calls } = makeCtx({
    rest: 'https://youtu.be/dQw4w9WgXcQ',
    ytdlpDeps: { execFileImpl: impl, fetchImpl }
  });
  await runYoutube(ctx);
  assert.ok(fetchUrls.some((u) => u.includes('p.oceansaver.in')));
  assert.equal(calls.outbound.length, 1);
  assert.equal(calls.outbound[0].content.video.url, 'https://cdn.example/v.mp4');
  assert.equal(calls.replies.length, 0);
});

test('1.13.0: extractUrl و wantsAudioOnly وحالات الاستخدام', () => {
  assert.equal(extractUrl('شوف https://youtu.be/abc123).'), 'https://youtu.be/abc123');
  assert.equal(extractUrl('بلا رابط'), '');
  assert.equal(wantsAudioOnly('صوت https://youtu.be/x'), true);
  assert.equal(wantsAudioOnly('https://youtu.be/x mp3'), true);
  assert.equal(wantsAudioOnly('https://youtu.be/x'), false);
  const ids = ytdlpCommands.map((c) => c.id);
  assert.deepEqual(ids, ['ytQualities', 'youtube']);
  assert.ok(ytdlpCommands.every((c) => c.category === 'tools' && c.description && c.run));
  assert.ok(YTDLP_NAMES.includes('جودات') && YTDLP_NAMES.includes('يوتيوب'));
});

test('1.13.0: hasFfmpeg يرجع false عند غياب ffmpeg وtrue عند وجوده', async () => {
  const missing = fakeExec();
  assert.equal(await hasFfmpeg({ env: {}, execFileImpl: missing.impl }), false);
  const present = (bin, args, opts, cb) => cb(null, 'ffmpeg version 6', '');
  assert.equal(await hasFfmpeg({ env: {}, execFileImpl: present }), true);
});
