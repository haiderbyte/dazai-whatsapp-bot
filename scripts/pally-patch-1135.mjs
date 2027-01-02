// سكربت مؤقت لتعديلات 1.13.5 (يُشغَّل داخل وورك فلو pally-patch-1135 ثم يُحذف)
import { promises as fs } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DRY = process.env.PATCH_DRY === '1';

function fail(msg) {
  throw new Error(msg);
}

async function read(rel) {
  return fs.readFile(path.join(ROOT, rel), 'utf8');
}

async function write(rel, content) {
  const target = path.join(ROOT, rel);
  if (!DRY) await fs.writeFile(target, content, 'utf8');
  console.log(`patched ${rel} (${content.length} chars)`);
}

function replaceOnce(src, oldText, newText, label) {
  const first = src.indexOf(oldText);
  if (first < 0) fail(`anchor not found: ${label}`);
  if (src.indexOf(oldText, first + 1) >= 0) fail(`anchor not unique: ${label}`);
  return src.slice(0, first) + newText + src.slice(first + oldText.length);
}

function replaceAll(src, oldText, newText, label, expected) {
  const parts = src.split(oldText);
  const count = parts.length - 1;
  if (count === 0) fail(`anchor not found: ${label}`);
  if (expected && count !== expected) fail(`anchor count ${count} != ${expected}: ${label}`);
  return parts.join(newText);
}

function replaceBetween(src, startMarker, endMarker, replacement, label) {
  const s = src.indexOf(startMarker);
  if (s < 0) fail(`start not found: ${label}`);
  const e = src.indexOf(endMarker, s + startMarker.length);
  if (e < 0) fail(`end not found: ${label}`);
  return src.slice(0, s) + replacement + src.slice(e);
}

// ---------------------------------------------------------------------------
// 1) package.json → 1.13.5
// ---------------------------------------------------------------------------
{
  let src = await read('package.json');
  src = replaceOnce(src, '"version": "1.13.4"', '"version": "1.13.5"', 'package.json version');
  await write('package.json', src);
}

// ---------------------------------------------------------------------------
// 2) src/lib/ytdlp.js — قائمة الجودات المعلّقة لكل محادثة + مطابقة الاختيار
// ---------------------------------------------------------------------------
{
  let src = await read('src/lib/ytdlp.js');
  const anchor = `export function clearFormatCache() {
  formatCache.clear();
}`;
  const addition = `${anchor}

/**
 * 1.13.5: آخر قائمة جودات أُرسلت لكل محادثة — عشان ينفع الاختيار بالرقم/النص/الترتيب
 * حتى لو ضاع معرّف الزر (ytfmt:token:index) في رد واتساب.
 */
const pendingByChat = new Map();

/** يخزّن آخر قائمة جودات أُرسلت لمحادثة (تُستعمل لاختيار الزر لو ضاع المعرّف) */
export function rememberPendingSelection(chatKey, token, formats, now = Date.now()) {
  const key = String(chatKey || '');
  if (!key || !token) return;
  pendingByChat.set(key, {
    token,
    at: now,
    formats: (Array.isArray(formats) ? formats : []).map((f) => ({
      label: String(f?.label || ''),
      kind: String(f?.kind || 'video'),
      filesize: f?.filesize || null,
      approxSize: Boolean(f?.approxSize)
    }))
  });
  while (pendingByChat.size > 300) pendingByChat.delete(pendingByChat.keys().next().value);
}

/** يجلب آخر قائمة جودات لمحادثة (أو null إن انتهت مدتها 15 دقيقة) */
export function getPendingSelection(chatKey, now = Date.now()) {
  const key = String(chatKey || '');
  const hit = pendingByChat.get(key);
  if (!hit) return null;
  if (now - hit.at > YTDLP_FORMAT_TTL_MS) {
    pendingByChat.delete(key);
    return null;
  }
  return hit;
}

export function clearPendingSelections() {
  pendingByChat.clear();
}

/** يحوّل نص اختيار المستخدم لصورة مبسّطة للمقارنة (أرقام لاتينية، بلا إيموجي/رموز) */
function normalizeChoiceText(input) {
  return String(input || '')
    .replace(/[\\u0660-\\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\\u06F0-\\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[\\u064B-\\u065F\\u0670\\u0640]/g, '')
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\\p{L}\\p{N}.]+/gu, '');
}

/**
 * 1.13.5: يطابق رد المستخدم على قائمة الجودات (معرّف الزر أو نصه أو ترتيبه)
 * مع جودات آخر قائمة أُرسلت للمحادثة ويرجع ترتيب الجودة (0-based) أو -1.
 * - id: معرّف الزر (ytfmt:<token>:<i>) لو وصل كاملًا.
 * - text: نص الزر (مثل «🎬 576p · 755.2 KB») أو اسم الجودة «576p» أو رقمها «2».
 * - index: ترتيب الزر من واتساب (selectedIndex/template index) إن وُجد.
 */
export function matchFormatChoice(pending, { id = '', text = '', index = null } = {}) {
  const formats = Array.isArray(pending?.formats) ? pending.formats : [];
  if (!formats.length) return -1;
  if (typeof id === 'string') {
    const m = id.match(/^ytfmt:([a-f0-9]{4,20}):(\\d{1,2})$/i);
    if (m && String(m[1]).toLowerCase() === String(pending.token || '').toLowerCase()) {
      const i = Number(m[2]);
      if (i >= 0 && i < formats.length) return i;
    }
  }
  const raw = String(text || '').trim();
  if (raw) {
    const digits = raw
      .replace(/[\\u0660-\\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
      .replace(/[\\u06F0-\\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
    const numMatch = digits.match(/^(?:خيار\\s*)?([1-9])(?:\\s*\\))?$/);
    if (numMatch) {
      const i = Number(numMatch[1]) - 1;
      if (i >= 0 && i < formats.length) return i;
    }
    const wanted = normalizeChoiceText(raw);
    if (wanted) {
      const exact = formats.findIndex((f) => normalizeChoiceText(formatEntryLabel(f)) === wanted);
      if (exact >= 0) return exact;
      const byLabel = formats.findIndex((f) => {
        const lbl = normalizeChoiceText(f?.label);
        if (!lbl) return false;
        return wanted === lbl || wanted.includes(lbl) || (wanted.length >= 3 && lbl.includes(wanted));
      });
      if (byLabel >= 0) return byLabel;
    }
  }
  if (Number.isInteger(index) && index >= 0 && index < formats.length) return index;
  return -1;
}`;
  src = replaceOnce(src, anchor, addition, 'lib/ytdlp clearFormatCache');
  await write('src/lib/ytdlp.js', src);
}

// ---------------------------------------------------------------------------
// 3) src/plugins/ytdlp.js — الاختيار يشتغل بأي شكل + رد فوري ومهل
// ---------------------------------------------------------------------------
{
  let src = await read('src/plugins/ytdlp.js');

  src = replaceOnce(
    src,
    `  ytdlpTmpEnv\n} from '../lib/ytdlp.js';`,
    `  ytdlpTmpEnv,\n  ytError,\n  getPendingSelection,\n  matchFormatChoice,\n  rememberPendingSelection\n} from '../lib/ytdlp.js';`,
    'plugin ytdlp imports'
  );

  src = replaceOnce(
    src,
    `  const token = storeFormatSelection({
    url: link,
    title: info.title,
    webpageUrl: info.webpageUrl || link,
    formats
  });`,
    `  const token = storeFormatSelection({
    url: link,
    title: info.title,
    webpageUrl: info.webpageUrl || link,
    formats
  });
  // 1.13.5: نتذكر آخر قائمة لهذه المحادثة عشان الاختيار يشتغل بالرقم/النص لو ضاع معرّف الزر
  rememberPendingSelection(ctx.jid, token, formats);`,
    'plugin ytdlp remember pending'
  );

  src = replaceOnce(
    src,
    `  lines.push('اختر الجودة — التنزيل يبدأ بعد الاختيار:');`,
    `  lines.push('اختر الجودة بالزر أو اكتب رقمها — التنزيل يبدأ بعد الاختيار:');`,
    'plugin ytdlp hint line'
  );

  // استبدال دالة sendSelectedFormat كاملة (مع إضافة مهلة ورد فوري)
  const sendFnStart = `/** تنزيل الجودة التي اختارها المستخدم من أزرار «.تحميل» وإرسالها */
async function sendSelectedFormat(ctx, token, index) {`;
  const sendFnEnd = `/**
 * يجلب جودات الرابط بـyt-dlp ويرسلها كأزرار ytfmt:token:index.`;
  const newSendFn = `/** 1.13.5: مهل التنزيل والإرسال — حتى لا يسكت البوت أبدًا لو علق yt-dlp أو الإرسال */
export const SELECT_DOWNLOAD_TIMEOUT_MS = 120000;
export const SELECT_SEND_TIMEOUT_MS = 90000;

function withDeadline(promise, ms) {
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(ytError('timeout', 'deadline')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** تنزيل الجودة التي اختارها المستخدم من أزرار «.تحميل» وإرسالها */
async function sendSelectedFormat(ctx, token, index) {
  const entry = getFormatSelection(token);
  const format = entry?.formats?.[index];
  if (!entry || !format) {
    return ctx.reply(errFrame('انتهت صلاحية قائمة الجودات — أرسل الرابط مرة ثانية مع .تحميل', 'تحميل'));
  }
  if (format.filesize && format.filesize > YTDLP_MAX_SEND_BYTES) {
    return replyLink(ctx, {
      url: entry.webpageUrl || entry.url,
      title: entry.title,
      label: format.label,
      size: formatBytes(format.filesize)
    });
  }
  // 1.13.5: رد فوري قصير يوضّح أن الزر اشتغل وأن التنزيل جارٍ
  const sizeText = format.filesize ? formatBytes(format.filesize) : '';
  try {
    await ctx.reply(\`⬇️ جاري تنزيل \${format.label || 'الجودة'}\${sizeText ? \` (\${sizeText})\` : ''}...\`);
  } catch {
    /* الرد التوضيحي تحسيني */
  }
  await ctx.outbound?.typing?.(ctx.jid);
  const deps = depsOf(ctx);
  try {
    const runner = await resolveRunner(deps);
    const file = await withDeadline(
      downloadFormat({
        binPath: runner.binPath,
        prefixArgs: runner.prefixArgs,
        extraArgs: runner.extraArgs,
        url: entry.url,
        formatId: format.formatId,
        env: runner.env,
        execFileImpl: deps.execFileImpl,
        tmpRoot: deps.tmpRoot
      }),
      SELECT_DOWNLOAD_TIMEOUT_MS
    );
    const ok = await withDeadline(
      sendDownloaded(ctx, file, { title: entry.title, label: format.label, kind: format.kind }),
      SELECT_SEND_TIMEOUT_MS
    );
    if (!ok) return ctx.reply(\`ما قدرنا نرسل الملف — الرابط: \${entry.webpageUrl || entry.url}\`);
    return null;
  } catch (err) {
    ctx.logger?.warn?.({ err: err?.message, code: err?.code }, 'فشل تنزيل الجودة المختارة');
    if (err?.code === 'too_big') {
      return replyLink(ctx, {
        url: entry.webpageUrl || entry.url,
        title: entry.title,
        label: format.label,
        size: 'أكثر من 64 ميجا'
      });
    }
    try {
      return await ctx.reply(errFrame(ytdlpErrorMessage(err), 'تحميل'));
    } catch {
      return null;
    }
  }
}

`;
  src = replaceBetween(src, sendFnStart, sendFnEnd, newSendFn, 'plugin ytdlp sendSelectedFormat');

  // توسيع regex لرمز الاختيار في runQualities و showDownloadFormats
  src = replaceAll(
    src,
    `const sel = rest.match(/^([a-f0-9]{6,12})\\s+(\\d{1,2})$/i);`,
    `const sel = rest.match(/^([a-f0-9]{4,20})\\s+(\\d{1,2})$/i);`,
    'plugin ytdlp sel regex',
    2
  );

  // showDownloadFormats: قبول الاختيار من آخر قائمة جودات للمحادثة (رقم/اسم) قبل الرابط
  src = replaceOnce(
    src,
    `async function showDownloadFormats(ctx) {
  const rest = String(ctx.rest || '').trim();
  const sel = rest.match(/^([a-f0-9]{4,20})\\s+(\\d{1,2})$/i);
  if (sel) {
    await sendSelectedFormat(ctx, sel[1], Number(sel[2]));
    return { shown: true };
  }
  const link = extractUrl(rest);
  if (!link) return { shown: false };`,
    `async function showDownloadFormats(ctx) {
  const rest = String(ctx.rest || '').trim();
  const sel = rest.match(/^([a-f0-9]{4,20})\\s+(\\d{1,2})$/i);
  if (sel) {
    await sendSelectedFormat(ctx, sel[1], Number(sel[2]));
    return { shown: true };
  }
  // 1.13.5: لو المستخدم رد برقم الجودة أو اسمها (بعد قائمة الجودات) ننزّل اختياره مباشرة
  const pending = getPendingSelection(ctx.jid);
  if (pending && rest && !extractUrl(rest)) {
    const idx = matchFormatChoice(pending, { text: rest });
    if (idx >= 0) {
      await sendSelectedFormat(ctx, pending.token, idx);
      return { shown: true };
    }
  }
  const link = extractUrl(rest);
  if (!link) return { shown: false };`,
    'plugin ytdlp showDownloadFormats head'
  );

  await write('src/plugins/ytdlp.js', src);
}

// ---------------------------------------------------------------------------
// 4) src/handler.js — قراءة رد الأزرار مبكرًا + مطابقة مع آخر قائمة جودات
// ---------------------------------------------------------------------------
{
  let src = await read('src/handler.js');

  src = replacdOnce(
    src,
    `import { buildWelcomeImage } from './lib/stellar-media.js';`,
    `import { buildWelcomeImage } from './lib/stellar-media.js';\n// 1.13.5: اختيار الجودة من آخر قائمة جودات أُرسلت للمحادثة (لو ضاع معرّف الزر)\nimport { getPendingSelection, matchFormatChoice } from './lib/ytdlp.js';`,
    'handler import ytdlp lib'
  );

  // قراءة ترتيب الزر (selectedIndex) في القراءة اليدوية
  src = replaceOnce(
    src,
    `  if (m.templateButtonReplyMessage) {
    return {
      type: 'template',
      id: m.templateButtonReplyMessage.selectedId || '',
      text: m.templateButtonReplyMessage.selectedDisplayText || ''
    };
  }`,
    `  if (m.templateButtonReplyMessage) {
    return {
      type: 'template',
      id: m.templateButtonReplyMessage.selectedId || '',
      text: m.templateButtonReplyMessage.selectedDisplayText || '',
      index: Number.isInteger(m.templateButtonReplyMessage.selectedIndex)
        ? m.templateButtonReplyMessage.selectedIndex
        : null
    };
  }`,
    'handler template index'
  );

  // فكّ الأغلفة في القراءة اليدوية لردود الأزرار
  src = replaceOnce(
    src,
    `  const m = msg?.message;
  if (!m) return null;`,
    `  const rawMessage = msg?.message;
  // 1.13.5: نفكّ الأغلفة (ephemeral/عرض مرة واحدة…) قبل قراءة رد الزر
  const m =
    (typeof baileys.normalizeMessageContent === 'function'
      ? baileys.normalizeMessageContent(rawMessage)
      : rawMessage) || rawMessage;
  if (!m) return null;`,
    'handler readInteractiveResponse unwrap'
  );

  // قراءة الرد التفاعلي قبل فحص النص الفارغ حتى لا تُسقط ردود الأزرار بلا نص
  src = replaceOnce(
    src,
    `    const text = extractMessageText(msg.message) || '';
    if (!text && !viewOnceMedia && !msg.message.protocolMessage) {
      // نُخزن الوسائط الخام فقط لإمكانية التحميل كرد
      this.rawCache.set(key.id, msg.message);
      return;
    }`,
    `    const text = extractMessageText(msg.message) || '';
    // 1.13.5: نقرأ رد الزر مبكرًا — بعض ردود الأزرار تجي بلا selectedId/نص
    const interactive = readInteractiveResponse(msg);
    const hasInteractiveReply = Boolean(
      interactive &&
        (interactive.id || interactive.text || interactive.params || Number.isInteger(interactive.index))
    );
    if (!text && !viewOnceMedia && !msg.message.protocolMessage && !hasInteractiveReply) {
      // نُخزن الوسائط الخام فقط لإمكانية التحميل كرد
      this.rawCache.set(key.id, msg.message);
      return;
    }`,
    'handler early interactive check'
  );

  src = replaceOnce(
    src,
    `    // الردود التفاعلية (أزرار/قوائم)
    const interactive = readInteractiveResponse(msg);
    let parsed = { isCommand: false };`,
    `    // الردود التفاعلية (أزرار/قوائم) — interactive مقروءة فوق
    let parsed = { isCommand: false };`,
    'handler remove duplicate interactive declaration'
  );

  src = replaceOnce(
    src,
    `      } else if (interactionId.startsWith('ytfmt:')) {
        // 1.13.4: أزرار جودات yt-dlp (ytfmt:<token>:<index>) → أمر «تحميل» (أزيل أمر جودات في 1.13.2)
        const value = interactionId.slice(6).replace(/:/g, ' ').trim();
        parsed = {
          isCommand: true,
          rawName: 'تحميل',
          name: normalizeArabic('تحميل'),
          rest: value,
          args: value ? value.split(/\\s+/).filter(Boolean) : []
        };
      }
    }
    if (!parsed.isCommand) {
      parsed = parseCommand(text, this.cfg.prefixes);
    }`,
    `      } else if (interactionId.startsWith('ytfmt:')) {
        // 1.13.4: أزرار جودات yt-dlp (ytfmt:<token>:<index>) → أمر «تحميل» (أزيل أمرة از في 1.13.2)
        const value = interactionId.slice(6).replace(/:/g, ' ').trim();
        parsed = {
          isCommand: true,
          rawName: 'تحميل',
          name: normalizeArabic('تحميل'),
          rest: value,
          args: value ? value.split(/\\s+/).filter(Boolean) : []
        };
      }
    }
    // 1.13.5: أي ردة تفاعلي مع معرّف للمعروف أي معرّف معروف → نطابقه مع آخر قائمة جودات للمحادثة
    // (ترتيب الزر selectedIndex، نص الزر، اسم الجودة، أو رقمها)
    if (interactive && !parsed.isCommand) {
      const pending = getPendingSelection(jid);
      if (pending) {
        const idx = matchFormatChoice(pending, {
          id: interactionId || (typeof interactive.id === 'string' ? interactive.id : ''),
          text: interactive.text || interactive.title || text,
          index: Number.isInteger(interactive.index) ? interactive.index : null
        });
        if (idx >= 0) {
          const value = \`\${pending.token} \${idx}\`;
          parsed = {
            isCommand: true,
            rawName: 'تحميل',
            name: normalizeArabic('تحميل'),
            rest: value,
            args: [pending.token, String(idx)]
          };
        }
      }
      // تشخيص للمالك عند وصول رد زر غير معروف (مرة كل 10 دقائق) — يساعد على تشخيص أي زر آخر
      if (!parsed.isCommand) {
        this.logger?.warn?.(
          {
            type: interactive.type,
            id: interactionId,
            text: interactive.text,
            index: interactive.index,
            keys: Object.keys(msg.message || {})
          },
          'رد زر غير معروف'
        );
        const nowUnknown = Date.now();
        if (owner && (!this._unknownButtonAt || nowUnknown - this._unknownButtonAt > 600000)) {
          this._unknownButtonAt = nowUnknown;
          await this._safeSend(
            jid,
            \`🔘 رد زر غير معروف: type=\${interactive.type || '?'} id=\${String(interactionId || '-').slice(0, 40)} text=\${String(interactive.text || text || '-').slice(0, 60)} index=\${interactive.index ?? '-'}\`,
            msg
          );
        }
      }
    }
    if (!parsed.isCommand) {
      parsed = parseCommand(text, this.cfg.prefixes);
    }
    // 1.13.5: لو رد المستخدم برقم الجودة/نصها كرسالة عادية بعد قائمة الجودات
    if (!parsed.isCommand && text) {
      const pendingText = getPendingSelection(jid);
      if (pendingText) {
        const idx = matchFormatChoice(pendingText, { text });
        if (idx >= 0) {
          const value = \`\${pendingText.token} \${idx}\`;
          parsed = {
            isCommand: true,
            rawName: 'تحميل',
            name: normalizeArabic('تحميل'),
            rest: value,
            args: [pendingText.token, String(idx)]
          };
        }
      }
    }`,
    'handler interactive pending fallback'
  );

  await write('src/handler.js', src);
}

// ---------------------------------------------------------------------------
// 5) whatsnew.js — أسطر 1.13.5
// ---------------------------------------------------------------------------
{
  let src = await read('src/plugins/whatsnew.js');
  src = replaceOnce(
    src,
    '    const lines = [\n      `${ORN.star} 1.13.4:',
    `    const lines = [
      \`\${ORN.star} 1.13.5: أزرار جودات .تحميل كانت ما تستجيب — الآن الاختيار يطابق معرّف الزر أو ترتيبه (selectedIndex) أو نص الزر أو رقمه، حتى لو وصل رد الزر بدون معرّف\`,
      \`\${ORN.star} 1.13.5: بعد اختيار الجودة يرد البوت فورًا «⬇️ جاري تنزيل …» ثم يرسل الملف؛ مهلة 120 ثانية للتنزيل و90 ثانية للإرسال، وأي فشل أو تأخر يرد برسالة عربية واضحة (ما يسكت أبدًا)\`,
      \`\${ORN.star} 1.13.5: يمكنك اختيار الجودة برقمها — أرسل «2» أو «576p» أو «.تحميل 2» بعد ما توصل قائمة الجودات\`,
      \`\${ORN.star} 1.13.5: قراءة ردود الأزرار تفكّ أغلفة ephemeral/العرض مرة واحدة، وللمالك تشخيص قصير لو وصل رد زر غير معروف\`,
      \`\${ORN.star} 1.13.4:`,
    'whatsnew 1.13.5 lines'
  );
  await write('src/plugins/whatsnew.js', src);
}

// ---------------------------------------------------------------------------
// 6) تحديث تأكيدات الاختبارات القديمة (صار فيه رد «جاري تنزيل»)
// ---------------------------------------------------------------------------
{
  let src = await read('test/ytdlp.test.js');
  src = replaceOnce(
    src,
    `    assert.match(calls.videos[0].caption, /12 B/);
    assert.equal(calls.replies.length, 0);`,
    `    assert.match(calls.videos[0].caption, /12 B/);
    assert.equal(calls.replies.length, 1, 'رد فوري «جاري تنزيل» قبل التنزيل');
    assert.match(calls.replies[0], /جاري تنزيل/);`,
    'test ytdlp selection reply assert'
  );
  await write('test/ytdlp.test.js', src);

  let src2 = await read('test/ytdlp-1131.test.js');
  src2 = replaceOnce(
    src2,
    `    assert.equal(pickCalls.videos[0].buffer.toString(), 'OK_BYTES');
    assert.equal(pickCalls.replies.length, 0);`,
    `    assert.equal(pickCalls.videos[0].buffer.toString(), 'OK_BYTES');
    assert.equal(pickCalls.replies.length, 1, 'رد فوري «جاري تنزيل»');
    assert.match(pickCalls.replies[0], /جاري تنزيل/);`,
    'test ytdlp-1131 selection reply assert'
  );
  await write('test/ytdlp-1131.test.js', src2);
}

// ---------------------------------------------------------------------------
// 6.5) ملف اختبارات 1.13.5 (منسوخ من scripts/pally-1135-test.txt المدية)
// ---------------------------------------------------------------------------
if (!DRY) {
  const testSrc = await read('scripts/pally-1135-test.txt');
  await fs.writeFile(path.join(ROOT, 'test', 'ytdlp-1135.test.js'), testSrc, 'utf8');
  console.log('created test/ytdlp-1135.test.js');
}

// ---------------------------------------------------------------------------
// 7) README — قسم تحديث 1.13.5
// ---------------------------------------------------------------------------
{
  let src = await read('README.md');
  const section = `

---

## تحديث 1.13.5 — إصلاح أزرار جودات \`.تحميل\`

- الضغط على زر الجودة في قائمة \`.تحميل\` كان لا يستجيب (البوت يسكت). الآن يُقرأ رد الزر من كل الأشكال (\`templateButtonReplyMessage\` / \`buttonsResponseMessage\` / \`interactiveResponseMessage\` / \`listResponseMessage\`) حتى داخل أغلفة ephemeral/العرض مرة واحدة، وإن ضاع معرّف الزر (\`ytfmt:token:index\`) يُطابق الاختيار مع آخر قائمة جودات أُرسلت للمحادثة عبر: ترتيب الزر (\`selectedIndex\`)، نص الزر («🎬 576p · 755.2 KB»)، اسم الجودة («576p»)، أو رقمها («2»).
- بعد اختيار الجودة يرد البوت فورًا «⬇️ جاري تنزيل … (الحجم)» ثم ينزّل ويرسل الملف. مهلة 120 ثانية للتنزيل و90 ثانية للإرسال، وأي فشل أو تأخّر يرد برسالة عربية واضحة بدل السكوت.
- يمكن اختيار الجودة برسالة عادية بعد القائمة: «2» أو «576p» أو «.تحميل 2» (صالحة 15 دقيقة مثل الأزرار).
- رد الزر غير المعروف يُسجَّل، ويوصل للمالك تشخيص قصير (مرة كل 10 دقائق) بنوعه ومعرّفه ونصه.
`;
  if (!src.endsWith('\n')) src += '\n';
  src += section;
  await write('README.md', src);
}

console.log('PATCH_1135_DONE');
