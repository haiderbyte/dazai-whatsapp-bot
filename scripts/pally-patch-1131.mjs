/**
 * ملف مؤقت (يُحذف بعد التشغيل): يطبّق تعديلات 1.13.1 — yt-dlp أولًا في «.تحميل»
 * لكل المواقع (يوتيوب، تيك توك، إنستغرام، فيسبوك، X، سناب، بينترست...) ودعم سناب في .تحميل.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const read = (p) => readFile(path.join(root, p), 'utf8');
const write = (p, s) => writeFile(path.join(root, p), s, 'utf8');

function replaceOnce(content, anchor, replacement, label) {
  const count = content.split(anchor).length - 1;
  if (count !== 1) throw new Error(`[${label}] expected anchor once, found ${count}`);
  return content.replace(anchor, replacement);
}

// 1) src/plugins/ytdlp.js: tryYtDlpDownload + وصف عام لكل المواقع
{
  const p = 'src/plugins/ytdlp.js';
  let s = await read(p);
  if (!s.includes('export async function tryYtDlpDownload')) {
    const fn = `/**
 * 1.13.1: محاولة تحميل رابط بأي منصة يدعمها yt-dlp (يوتيوب، تيك توك، إنستغرام،
 * فيسبوك، تويتر/X، سناب شات، بينترست...) — يستخدمها أمر «.تحميل» قبل مصادره الخاصة.
 * ترجع { sent: true } إذا أرسلت الوسائط، { handled: true } إذا رُد برابط (ملف أكبر من 64MB)،
 * أو { sent: false, handled: false } ليكمل الأمر للمصادر القديمة.
 */
export async function tryYtDlpDownload(ctx, { link, audio = false } = {}) {
  const url = extractUrl(link) || String(link || '').trim();
  if (!/^https?:\\/\\//i.test(url)) return { sent: false, handled: false };
  const deps = depsOf(ctx);
  try {
    const info = await fetchVideoInfo(url, deps);
    const ffmpegAvailable = await hasFfmpeg({ env: deps.env, execFileImpl: deps.execFileImpl });
    const formats = pickFormats(info, { ffmpegAvailable });
    const picked = audio
      ? formats.find((f) => f.kind === 'audio') || {
          kind: 'audio',
          label: 'صوت m4a',
          formatId: DEFAULT_AUDIO_FORMAT,
          ext: 'm4a',
          filesize: null
        }
      : formats.find((f) => f.kind === 'video') || {
          kind: 'video',
          label: '720p',
          formatId: DEFAULT_VIDEO_FORMAT,
          ext: 'mp4',
          filesize: null
        };
    const webpageUrl = info.webpageUrl || url;
    if (picked.filesize && picked.filesize > YTDLP_MAX_SEND_BYTES) {
      await replyLink(ctx, {
        url: webpageUrl,
        title: info.title,
        label: picked.label,
        size: formatBytes(picked.filesize)
      });
      return { sent: false, handled: true };
    }
    const { binPath } = await ensureYtDlp(deps);
    const file = await downloadFormat({
      binPath,
      url,
      formatId: picked.formatId,
      env: deps.env,
      execFileImpl: deps.execFileImpl,
      tmpRoot: deps.tmpRoot
    });
    const ok = await sendDownloaded(ctx, file, { title: info.title, label: picked.label, kind: picked.kind });
    if (!ok) return { sent: false, handled: false };
    return { sent: true, handled: true };
  } catch (err) {
    if (err?.code === 'too_big') {
      await replyLink(ctx, { url, title: '', label: audio ? 'صوت' : '720p', size: 'أكثر من 64 ميجا' });
      return { sent: false, handled: true };
    }
    ctx.logger?.warn?.({ err: err?.message, code: err?.code }, 'فشل yt-dlp — نكمل بالمصادر الخاصة');
    return { sent: false, handled: false };
  }
}

`;
    const anchor = 'export const ytdlpCommands = [';
    s = replaceOnce(s, anchor, fn + anchor, 'ytdlp insert');
  }
  s = s.replace(
    "'جودات فيديو يوتيوب مع الحجم — اختر الجودة ويُنزَّل الفيديو أو الصوت'",
    "'جودات الفيديو من أي موقع يدعمه yt-dlp (يوتيوب، تيك توك، إنستغرام، فيسبوك، X، سناب، بينترست...) مع الحجم — اختر الجودة'"
  );
  s = s.replace(
    "'ما لقيت جودات قابلة للتحميل لهذا الرابط. جرّب .يوتيوب مباشرة.'",
    "'ما لقيت جودات قابلة للتحميل لهذا الرابط. جرّب .تحميل مباشرة.'"
  );
  await write(p, s);
  console.log('✓ src/plugins/ytdlp.js: أُضيف tryYtDlpDownload ووصف عام لكل المواقع');
}

// 2) src/plugins/yuki-11026.js: .تحميل يجرّب yt-dlp أولًا + منصة سناب شات
{
  const p = 'src/plugins/yuki-11026.js';
  let s = await read(p);
  if (!s.includes('tryYtDlpDownload')) {
    s = replaceOnce(
      s,
      "import { parseNezukoPinterest, fetchInstagram, resolveInstagramLink } from './downloads.js';",
      "import { parseNezukoPinterest, fetchInstagram, resolveInstagramLink } from './downloads.js';\n// 1.13.1: yt-dlp أولًا في .تحميل لكل المواقع المدعومة\nimport { tryYtDlpDownload } from './ytdlp.js';",
      'yuki import'
    );
  }
  if (!s.includes("return 'snapchat'")) {
    s = replaceOnce(
      s,
      "  if (/instagram\\.com|instagr\\.am/.test(u)) return 'instagram';",
      "  if (/instagram\\.com|instagr\\.am/.test(u)) return 'instagram';\n  if (/snapchat\\.com/.test(u)) return 'snapchat';",
      'detect snapchat'
    );
  }
  s = s.replace(
    "'تحميل عام من أي رابط (فيسبوك، بينترست، يوتيوب، تيك توك، إنستغرام، تويتر، ميديا فاير، درايف) بطُرق YukiBot-MD'",
    "'تحميل عام من أي رابط — yt-dlp أولًا (يوتيوب، تيك توك، إنستغرام، فيسبوك، X، سناب شات، بينترست...) ثم المصادر القديمة'"
  );
  if (!s.includes('viaYtDlp')) {
    s = replaceOnce(
      s,
      '      typing(ctx);\n      // منصّة غير مدرجة → مصدر nezuko العام (all-download-media-v3 يكتشف المنصة تلقائيًا)',
      [
        '      typing(ctx);',
        '      // 1.13.1: yt-dlp أولًا لأي رابط (يوتيوب، تيك توك، إنستغرام، فيسبوك، X، سناب شات، بينترست...)',
        "      if (platform !== 'mediafire' && platform !== 'drive') {",
        "        const viaYtDlp = await tryYtDlpDownload(ctx, { link, audio: mode === 'audio' });",
        '        if (viaYtDlp.sent || viaYtDlp.handled) return null;',
        '      }',
        '      // منصّة غير مدرجة → مصدر nezuko العام (all-download-media-v3 يكتشف المنصة تلقائيًا)'
      ].join('\n'),
      'download ytdlp first'
    );
  }
  s = s.replace(
    "'الروابط المدعومة: فيسبوك، بينترست، يوتيوب، تيك توك، إنستغرام، تويتر، ميديا فاير، درايف.'",
    "'الروابط المدعومة: يوتيوب، تيك توك، إنستغرام، فيسبوك، تويتر/X، سناب شات، بينترست، ميديا فاير، درايف.'"
  );
  if (!s.includes("platform === 'snapchat'")) {
    s = replaceOnce(
      s,
      "      else if (platform === 'instagram') out = await downloadInstagram(ctx, link);",
      "      else if (platform === 'instagram') out = await downloadInstagram(ctx, link);\n      else if (platform === 'snapchat') out = await downloadSnapchat(ctx, link);",
      'route snapchat'
    );
  }
  await write(p, s);
  console.log('✓ src/plugins/yuki-11026.js: .تحميل يجرّب yt-dlp أولًا ويدعم سناب');
}

// 3) package.json: 1.13.1
{
  const p = 'package.json';
  const pkg = JSON.parse(await read(p));
  pkg.version = '1.13.1';
  await write(p, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log('✓ package.json: 1.13.1');
}

// 4) whatsnew: أسطر 1.13.1
{
  const p = 'src/plugins/whatsnew.js';
  let s = await read(p);
  if (!s.includes('1.13.1')) {
    const anchor = '    const lines = [\n';
    const lines = [
      "      `${ORN.star} 1.13.1: .تحميل صار يستخدم yt-dlp أولًا لكل المواقع (يوتيوب، تيك توك، إنستغرام، فيسبوك، تويتر/X، سناب شات، بينترست...) ثم يرجع للمصادر القديمة عند الفشل`,",
      "      `${ORN.star} 1.13.1: .جودات تعرض جودات أي موقع يدعمه yt-dlp مو يوتيوب بس، و.تحميل صوت يجيب m4a من أي موقع`,",
      ''
    ].join('\n');
    s = replaceOnce(s, anchor, anchor + lines, 'whatsnew 1131');
    await write(p, s);
    console.log('✓ src/plugins/whatsnew.js: أُضيفت أسطر 1.13.1');
  }
}

// 5) التوثيق
const docsSection = `## تحديث 1.13.1 — yt-dlp لكل المواقع
- \`.تحميل <رابط>\` (و\`.نزل\`/\`.dl\`) يجرّب yt-dlp أولًا لأي رابط من المواقع التي يدعمها: يوتيوب، تيك توك، إنستغرام، فيسبوك، تويتر/X، سناب شات، بينترست وغيرها — وإن فشل يرجع لمصدر المنصة القديم ثم مصدر nezuko العام.
- \`.تحميل صوت <رابط>\` يجيب الصوت m4a من أي موقع يدعمه yt-dlp.
- \`.جودات <رابط>\` تعرض جودات أي رابط (مو يوتيوب بس) مع الحجم بأزرار.
- \`.تحميل\` يدعم الآن روابط سناب شات مباشرة (spotlight/add) عبر مصدر nezuko.`;

for (const p of ['README.md', 'COMMANDS.ar.md', 'كل-الأوامر.md']) {
  const s = await read(p);
  if (!s.includes('## تحديث 1.13.1')) {
    await write(p, `${s.replace(/\s+$/, '')}\n\n---\n\n${docsSection}\n`);
    console.log(`✓ ${p}: أُلحق قسم تحديث 1.13.1`);
  }
}

{
  const p = 'CREDITS.md';
  const section = `## yt-dlp لكل المواقع (1.13.1)
- \`tryYtDlpDownload\` في \`src/plugins/ytdlp.js\`: يُستخدم في \`.تحميل\` قبل مصادر المنصات القديمة (يوتيوب، تيك توك، إنستغرام، فيسبوك، تويتر/X، سناب شات، بينترست...) عبر أداة yt-dlp الرسمية.`;
  const s = await read(p);
  if (!s.includes('## yt-dlp لكل المواقع (1.13.1)')) {
    await write(p, `${s.replace(/\s+$/, '')}\n\n${section}\n`);
    console.log('✓ CREDITS.md: أُلحق قسم 1.13.1');
  }
}

console.log('DONE');
