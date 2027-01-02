/**
 * سكربت مؤقت (1.13.2): يحدّث ملفات التوثيق بعد جعل yt-dlp أمرًا واحدًا «.تحميل».
 * يُحذف مع الورك فلو المؤقت بعد الرفع.
 */
import fs from 'node:fs';

const NEW_SECTION = [
  '## تحديث 1.13.2 — yt-dlp أمر واحد فقط: `.تحميل`',
  '',
  '- `.تحميل <رابط>` صار هو الأمر الوحيد لـyt-dlp: يجلب جودات الفيديو من أي موقع يدعمه (يوتيوب، تيك توك، إنستغرام، فيسبوك، تويتر/X، سناب شات، بينترست...) ويرسلها كأزرار (فيديو بملف واحد mp4 حتى 720p + صوت m4a)، والضغط على الجودة ينزّلها ويرسلها في واتساب (حتى 64MB، وإلا يُرسل رابط الفيديو).',
  '- أُزيل أمرا `.جودات` و`.يوتيوب` من yt-dlp (من السجل والقائمة)؛ أمر `.يوتيوب` رجع لنسخته القديمة من YukiBot-MD (`api.lempi.lat`).',
  '- `.تحميل صوت <رابط>` يعرض جودات الصوت (m4a) فقط.',
  '- إن فشل yt-dlp (أو الرابط غير مدعوم عنده) يكمل نفس أمر `.تحميل` بمصادره القديمة (YukiBot-MD ثم nezuko) بلا ما يتغير شيء على المستخدم.',
  '- ينزّل البوت أداة yt-dlp المستقلة الرسمية (Linux x64 من إصدارات GitHub) تلقائيًا إلى مجلد `bin/` أول استخدام مع `chmod +x`، ولا ينزّل ffmpeg؛ إن غاب ffmpeg يكتفي بالجودات التي بملف واحد بلا دمج.',
  '- مهلة للجلب (90 ثانية) والتنزيل (4 دقائق)، تنظيف الملفات المؤقتة بعد الإرسال، ورسائل أخطاء عربية واضحة.'
].join('\n');

function replaceOld113x(text, label) {
  const idx = text.indexOf('## تحديث 1.13.0');
  if (idx < 0) throw new Error(`${label}: لم أجد قسم تحديث 1.13.0`);
  const head = text.slice(0, idx).replace(/\s*---\s*$/, '').trimEnd();
  return `${head}\n\n---\n\n${NEW_SECTION}\n`;
}

function swapRow(text, oldRow, newRow, label) {
  const parts = text.split(oldRow);
  if (parts.length !== 2) throw new Error(`${label}: عدد مطابقات الصف ${parts.length - 1} بدل 1`);
  return parts.join(newRow);
}

// README.md
{
  let t = fs.readFileSync('README.md', 'utf8');
  t = replaceOld113x(t, 'README.md');
  fs.writeFileSync('README.md', t);
}

// COMMANDS.ar.md
{
  let t = fs.readFileSync('COMMANDS.ar.md', 'utf8');
  t = replaceOld113x(t, 'COMMANDS.ar.md');
  t = swapRow(
    t,
    '| 📥 | `.تحميل` | تنزيل فيديو/صور من تيك توك وإنستغرام وبينترست ويوتيوب وفيسبوك (يكتشف المنصّة من الرابط) |',
    '| 📥 | `.تحميل` | تحميل من أي موقع يدعمه yt-dlp (يوتيوب، تيك توك، إنستغرام، فيسبوك، تويتر/X، سناب شات، بينترست...) — يعرض الجودات بأزرار ثم ينزّل اختيارك (حتى 64MB وإلا رابط)، وإن فشل يرجع لمصادر Yuki/nezuko القديمة |',
    'COMMANDS.ar.md'
  );
  fs.writeFileSync('COMMANDS.ar.md', t);
}

// كل-الأوامر.md
{
  let t = fs.readFileSync('كل-الأوامر.md', 'utf8');
  t = replaceOld113x(t, 'كل-الأوامر.md');
  t = swapRow(
    t,
    '| الأدوات | 📥 | `.تحميل` | تحميل عام من أي رابط: فيسبوك، بينترست، يوتيوب، تيك توك، إنستغرام، تويتر، ميديا فاير، درايف — كود YukiBot-MD |',
    '| الأدوات | 📥 | `.تحميل` | تحميل من أي موقع يدعمه yt-dlp (يوتيوب، تيك توك، إنستغرام، فيسبوك، تويتر/X، سناب شات، بينترست...) — يعرض الجودات بأزرار ثم ينزّل اختيارك (حتى 64MB وإلا رابط)، وإن فشل يرجع لمصادر Yuki/nezuko القديمة |',
    'كل-الأوامر.md'
  );
  fs.writeFileSync('كل-الأوامر.md', t);
}

// CREDITS.md
{
  let c = fs.readFileSync('CREDITS.md', 'utf8');
  const idx = c.indexOf('## yt-dlp (1.13.0)');
  if (idx < 0) throw new Error('CREDITS.md: لم أجد قسم yt-dlp (1.13.0)');
  const head = c.slice(0, idx).trimEnd();
  const section = [
    '## yt-dlp (1.13.0 – 1.13.2)',
    '- أداة **yt-dlp** الرسمية (https://github.com/yt-dlp/yt-dlp، Unlicense) — تُنزَّل نسختها المستقلة من إصدارات GitHub الرسمية (yt-dlp_linux/x64) إلى `bin/` أول استخدام، بلا أي مفتاح.',
    '- منذ 1.13.2 أمر واحد فقط: `.تحميل <رابط>` في `src/plugins/ytdlp.js` والوحدة `src/lib/ytdlp.js` — يعرض جودات yt-dlp كأزرار لكل المواقع ثم ينزّل الجودة المختارة ويرسلها مع تنظيف المؤقت (≤64MB وإلا رابط). أُزيل أمرا `.جودات` و`.يوتيوب` من yt-dlp وبقي `.يوتيوب` القديم من YukiBot-MD.',
    '- عند فشل yt-dlp يكمل `.تحميل` بمصادره القديمة نفسها (YukiBot-MD ثم nezuko) عبر أمر Yuki الأصلي المستخدم كاحتياط.'
  ].join('\n');
  fs.writeFileSync('CREDITS.md', `${head}\n\n${section}\n`);
}

console.log('docs updated: README.md, COMMANDS.ar.md, كل-الأوامر.md, CREDITS.md');
