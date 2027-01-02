/**
 * ملف مؤقت (يُحذف بعد التشغيل): يطبّق تعديلات 1.13.0 (yt-dlp) على الملفات القائمة.
 * التشغيل من جذر المستودع: node scripts/pally-patch-1130.mjs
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

function appendDoc(content, marker, section) {
  if (content.includes(marker)) return content;
  return `${content.replace(/\s+$/, '')}\n\n---\n\n${section}\n`;
}

// 1) src/handler.js: زر ytfmt → أمر «جودات»
{
  const p = 'src/handler.js';
  let s = await read(p);
  if (!s.includes("interactionId.startsWith('ytfmt:')")) {
    const anchor = "        };\n      }\n    }\n    if (!parsed.isCommand) {";
    const block = [
      '        };',
      "      } else if (interactionId.startsWith('ytfmt:')) {",
      '        // 1.13.0: أزرار جودات يوتيوب (ytfmt:<token>:<index>) → أمر «جودات»',
      "        const value = interactionId.slice(6).replace(/:/g, ' ').trim();",
      '        parsed = {',
      '          isCommand: true,',
      "          rawName: 'جودات',",
      "          name: normalizeArabic('جودات'),",
      '          rest: value,',
      '          args: value ? value.split(/\\s+/).filter(Boolean) : []',
      '        };',
      '      }',
      '    }',
      '    if (!parsed.isCommand) {'
    ].join('\n');
    s = replaceOnce(s, anchor, block, 'handler ytfmt');
    await write(p, s);
    console.log('✓ src/handler.js: أُضيف مسار زر ytfmt → جودات');
  } else {
    console.log('• src/handler.js: موجود مسبقًا');
  }
}

// 2) src/commands/index.js: تسجيل أوامر yt-dlp واستثناء أمر يوتيوب القديم من Yuki
{
  const p = 'src/commands/index.js';
  let s = await read(p);
  if (!s.includes("from '../plugins/ytdlp.js'")) {
    const anchor = "import { extraAiCommands } from '../plugins/extra-ai.js';";
    s = replaceOnce(
      s,
      anchor,
      `${anchor}\n// 1.13.0: أوامر yt-dlp (.جودات و.يوتيوب مع بديل للمصادر القديمة)\nimport { ytdlpCommands, YTDLP_NAMES } from '../plugins/ytdlp.js';`,
      'commands import'
    );
  }
  if (!s.includes('yukiListCommands')) {
    s = replaceOnce(
      s,
      '  const registeredCommands = [',
      [
        '  // 1.13.0: أوامر yt-dlp (.جودات .يوتيوب) تحل محل أمر يوتيوب القديم من YukiBot-MD',
        '  const ytdlpNames = new Set(YTDLP_NAMES.map((n) => normalizeArabic(n)));',
        '  const yukiListCommands = yuki11026Commands.filter(',
        '    (c) =>',
        '      !ytdlpNames.has(normalizeArabic(c.name)) &&',
        '      !(c.aliases || []).some((a) => ytdlpNames.has(normalizeArabic(a)))',
        '  );',
        '  const registeredCommands = ['
      ].join('\n'),
      'commands yuki filter'
    );
    s = replaceOnce(s, '    ...yuki11026Commands,', '    ...yukiListCommands,\n    ...ytdlpCommands,', 'commands list');
  }
  await write(p, s);
  console.log('✓ src/commands/index.js: سُجّلت أوامر yt-dlp واستُثني أمر يوتيوب القديم');
}

// 3) src/data/command-meta.js: إيموجي أمر .جودات
{
  const p = 'src/data/command-meta.js';
  let s = await read(p);
  if (!s.includes('ytQualities:')) {
    const anchor = "  youtube: '▶️',";
    s = replaceOnce(s, anchor, `${anchor}\n  // 1.13.0: جودات يوتيوب (yt-dlp)\n  ytQualities: '🎚️',`, 'command-meta');
    await write(p, s);
    console.log('✓ src/data/command-meta.js: أُضيف إيموجي ytQualities');
  } else {
    console.log('• src/data/command-meta.js: موجود مسبقًا');
  }
}

// 4) src/plugins/whatsnew.js: أسطر 1.13.0
{
  const p = 'src/plugins/whatsnew.js';
  let s = await read(p);
  if (!s.includes('1.13.0')) {
    const anchor = '    const lines = [\n';
    const lines = [
      "      `${ORN.star} 1.13.0: .جودات <رابط> — يعرض جودات يوتيوب مع الحجم كأزرار (ملف واحد mp4 حتى 720p + صوت m4a)، واختيارك ينزّل الفيديو/الصوت ويرسله (حتى 64MB)`,",
      "      `${ORN.star} 1.13.0: .يوتيوب يستخدم yt-dlp أولًا (ينزّل الأداة تلقائيًا أول مرة إلى bin/) ثم يرجع للمصادر القديمة عند الفشل`,",
      ''
    ].join('\n');
    s = replaceOnce(s, anchor, anchor + lines, 'whatsnew');
    await write(p, s);
    console.log('✓ src/plugins/whatsnew.js: أُضيفت أسطر 1.13.0');
  } else {
    console.log('• src/plugins/whatsnew.js: موجود مسبقًا');
  }
}

// 5) package.json: إصدار 1.13.0
{
  const p = 'package.json';
  const pkg = JSON.parse(await read(p));
  pkg.version = '1.13.0';
  await write(p, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log('✓ package.json: 1.13.0');
}

// 6) .gitignore: تجاهل مجلد bin (أداة yt-dlp تُنزَّل وقت التشغيل)
{
  const p = '.gitignore';
  let s = await read(p);
  if (!/^bin\/\s*$/m.test(s)) {
    s = `${s.replace(/\s+$/, '')}\n\n# أداة yt-dlp التي ينزّلها البوت أول استخدام\nbin/\n`;
    await write(p, s);
    console.log('✓ .gitignore: أُضيف bin/');
  } else {
    console.log('• .gitignore: موجود مسبقًا');
  }
}

// 7) التوثيق: أقسام تحديث 1.13.0
const docsSection = `## تحديث 1.13.0 — دعم yt-dlp
- \`.جودات <رابط>\`: يعرض جودات فيديو يوتيوب مع الحجم كأزرار (فيديو بملف واحد mp4 حتى 720p، وصوت m4a منفصل)، والضغط على الجودة ينزّلها ويرسلها في واتساب (حتى 64MB، وإلا يُرسل رابط الفيديو).
- \`.يوتيوب <رابط> [صوت]\`: يستخدم yt-dlp أولًا (فيديو 720p بملف واحد أو صوت m4a)، وإن فشل يرجع للمصادر القديمة (oceansaver في downloads.js).
- ينزّل البوت أداة yt-dlp المستقلة الرسمية (Linux x64 من إصدارات GitHub) تلقائيًا إلى مجلد \`bin/\` أول استخدام مع \`chmod +x\`، ولا ينزّل ffmpeg؛ إن غاب ffmpeg يكتفي بالجودات التي بملف واحد بلا دمج.
- مهلة للجلب (90 ثانية) والتنزيل (4 دقائق)، تنظيف الملفات المؤقتة بعد الإرسال، ورسائل أخطاء عربية واضحة.`;

for (const [p, marker] of [
  ['README.md', '## تحديث 1.13.0'],
  ['COMMANDS.ar.md', '## تحديث 1.13.0'],
  ['كل-الأوامر.md', '## تحديث 1.13.0']
]) {
  const s = await read(p);
  await write(p, appendDoc(s, marker, docsSection));
  console.log(`✓ ${p}: أُلحق قسم تحديث 1.13.0`);
}

{
  const p = 'CREDITS.md';
  const section = `## yt-dlp (1.13.0)
- أداة **yt-dlp** الرسمية (https://github.com/yt-dlp/yt-dlp، Unlicense) — تُنزَّل نسختها المستقلة من إصدارات GitHub الرسمية (yt-dlp_linux/x64) إلى \`bin/\` أول استخدام، بلا أي مفتاح.
- أوامر \`.جودات\` و\`.يوتيوب\` في \`src/plugins/ytdlp.js\` والوحدة \`src/lib/ytdlp.js\` (كتابة خاصة): قائمة الجودات كأزرار ثم تنزيل الجودة وإرسالها مع تنظيف المؤقت.
- \`.يوتيوب\` يحتفظ بمصدر oceansaver القديم (في \`downloads.js\`) كبديل عند فشل yt-dlp.`;
  const s = await read(p);
  await write(p, appendDoc(s, '## yt-dlp (1.13.0)', section));
  console.log('✓ CREDITS.md: أُلحق قسم yt-dlp');
}

console.log('DONE');
