/**
 * ملف: test/books-openlibrary-1123.test.js
 * اختبارات 1.12.3: بديل البحث عن الكتب بالعربية في أمر «.كتاب» —
 * بحث nezuko أولًا، ثم Open Library، ثم Internet Archive عند الفشل/الفراغ،
 * وتحميل الملفات من archive.org بصيغ epub/pdf/txt.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeArchiveId,
  decodeArchiveId,
  parseOpenLibraryBooks,
  parseArchiveBooks,
  archiveBookFileUrl,
  searchBooks,
  downloadBookFormat,
  clearBookCache,
  recallBook,
  yuki11026Commands
} from '../src/plugins/yuki-11026.js';

function jsonRes(body, ok = true) {
  return { ok, status: ok ? 200 : 502, async json() { return body; } };
}

test('encodeArchiveId/decodeArchiveId: ذهاب وإياب بأسماء فيها نقاط وشرطات', () => {
  clearBookCache();
  for (const id of ['muqaddimatalalla008800', 'MS.ARA.1937', 'Alkamil_Fi_Tarikh', '1_20200728_20200728']) {
    const enc = encodeArchiveId(id);
    assert.match(enc, /^ia-[\w-]+$/);
    assert.equal(decodeArchiveId(enc), id);
  }
  assert.equal(decodeArchiveId('20151'), '');
  assert.equal(decodeArchiveId('ia-'), '');
});

test('parseOpenLibraryBooks: يتجاهل بلا نسخة على archive.org وغير المتاح ويحوّل النتائج', () => {
  const payload = {
    docs: [
      { title: 'The Muqaddimah', author_name: ['Ibn Khaldūn', 'عبد الرحمن'], first_publish_year: 1858, ia: ['muqaddimatalalla008800'], ebook_access: 'public', public_scan_b: true },
      { title: 'بدون نسخة', author_name: ['x'], key: '/works/OL1W', ebook_access: 'no_ebook', public_scan_b: false },
      { title: 'مستعار فقط', author_name: ['y'], ia: ['borrowonly'], ebook_access: 'borrowable', public_scan_b: false },
      { title: '', ia: ['emptytitle'] }
    ]
  };
  const out = parseOpenLibraryBooks(payload);
  assert.equal(out.length, 1);
  assert.equal(out[0].title, 'The Muqaddimah');
  assert.equal(out[0].author, 'Ibn Khaldūn، عبد الرحمن');
  assert.equal(out[0].first_publish_year, 1858);
  assert.equal(out[0].source, 'openlibrary');
  assert.equal(decodeArchiveId(out[0].id), 'muqaddimatalalla008800');
});

test('parseArchiveBooks: يتجاهل الكتب المقيّدة ويأخذ أول مؤلف', () => {
  const payload = {
    response: {
      docs: [
        { identifier: 'Alkamil_Fi_Tarikh', title: 'الكامل في التاريخ', creator: ['ابن الأثير', 'آخر'], year: '1231', downloads: 67814 },
        { identifier: 'restricted1', title: 'مقيّد', 'access-restricted-item': true, downloads: 20 },
        { identifier: 'simple1', title: 'كتاب', creator: 'مؤلف', 'access-restricted-item': 'false', downloads: 5 },
        { title: 'بلا معرف' }
      ]
    }
  };
  const out = parseArchiveBooks(payload);
  assert.equal(out.length, 2);
  assert.equal(out[0].title, 'الكامل في التاريخ');
  assert.equal(out[0].author, 'ابن الأثير');
  assert.equal(out[0].downloads, 67814);
  assert.equal(decodeArchiveId(out[0].id), 'Alkamil_Fi_Tarikh');
  assert.equal(out[1].author, 'مؤلف');
});

test('archiveBookFileUrl: يبني رابط الملف حسب الصيغة ويحوّل الاسم العربي', async () => {
  const files = {
    result: [
      { name: '__ia_thumb.jpg', format: 'Item Tile' },
      { name: 'ألف ليلة وليلة كاملة_djvu.txt', format: 'DjVuTXT' },
      { name: 'ألف ليلة وليلة كاملة.pdf', format: 'Text PDF' },
      { name: 'ألف ليلة وليلة كاملة.epub', format: 'EPUB' }
    ]
  };
  const fetchImpl = async () => jsonRes(files);
  const id = '123boukrika44_maktoob_20140109_2134';
  const pdf = await archiveBookFileUrl(id, 'pdf', fetchImpl);
  assert.equal(pdf, `https://archive.org/download/${id}/${encodeURIComponent('ألف ليلة وليلة كاملة.pdf')}`);
  const epub = await archiveBookFileUrl(id, 'epub', fetchImpl);
  assert.ok(epub.endsWith(encodeURIComponent('ألف ليلة وليلة كاملة.epub')));
  const txt = await archiveBookFileUrl(id, 'txt', fetchImpl);
  assert.ok(txt.endsWith(encodeURIComponent('ألف ليلة وليلة كاملة_djvu.txt')));
  // صيغة غير موجودة
  const noFiles = async () => jsonRes({ result: [{ name: 'x.pdf', format: 'Text PDF' }] });
  assert.equal(await archiveBookFileUrl(id, 'epub', noFiles), '');
  // فشل الطلب
  const fail = async () => jsonRes(null, false);
  assert.equal(await archiveBookFileUrl(id, 'pdf', fail), '');
});

test('searchBooks: بحث nezuko يفشل → Open Library ثم Internet Archive', async () => {
  clearBookCache();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes('api.nezuko-wa.web.id')) return jsonRes({ error: 'bad' }, false);
    if (String(url).includes('openlibrary.org')) return jsonRes({ docs: [] });
    return jsonRes({
      response: {
        docs: [
          { identifier: 'Alkamil_Fi_Tarikh', title: 'الكامل في التاريخ', creator: 'ابن الأثير', downloads: 100 },
          { identifier: 'other_book_id', title: 'الكامل في التاريخ - نسخة ثانية', creator: 'آخر', downloads: 50 }
        ]
      }
    });
  };
  let listed = null;
  const ctx = {
    fetchImpl,
    reply: async () => null,
    replyList: async (payload) => { listed = payload; return null; }
  };
  await searchBooks(ctx, 'الكامل في التاريخ');
  assert.equal(calls.length, 3);
  assert.ok(calls[1].startsWith('https://openlibrary.org/search.json?'));
  assert.ok(calls[2].startsWith('https://archive.org/advancedsearch.php?'));
  assert.equal(new URL(calls[1]).searchParams.get('q'), 'الكامل في التاريخ');
  assert.ok(new URL(calls[2]).searchParams.get('q').startsWith('الكامل في التاريخ AND mediatype:texts'));
  assert.ok(listed && listed.sections[0].rows.length === 2);
  assert.equal(listed.sections[0].rows[0].description, 'ابن الأثير');
  // الكتاب يُحفظ في الذاكرة المؤقتة فيعمل زر الاختيار
  const id = listed.sections[0].rows[0].id.replace('book:pick:', '');
  assert.equal(decodeArchiveId(id), 'Alkamil_Fi_Tarikh');
  assert.equal(recallBook(id)?.title, 'الكامل في التاريخ');
});

test('searchBooks: نجاح nezuko لا يستدعي البدائل', async () => {
  clearBookCache();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return jsonRes({ success: true, results: [{ id: '1661', title: 'The Adventures of Sherlock Holmes', author: 'Arthur Conan Doyle' }] });
  };
  let panel = null;
  let sent = null;
  const ctx = {
    fetchImpl,
    reply: async () => null,
    panel: async (title, lines, opts) => { panel = { title, lines, opts }; return null; },
    outbound: { send: async (jid, content) => { sent = content; return { key: { id: 'm1' } }; } },
    jid: 'g@g.us'
  };
  await searchBooks(ctx, 'sherlock holmes');
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes('api.nezuko-wa.web.id'));
  assert.ok(panel?.opts?.buttons);
  // زر PDF لكتاب nezuko يبني رابط nezuko لا archive
  await downloadBookFormat(ctx, '1661', 'pdf');
  assert.equal(sent.document.url, 'https://api.nezuko-wa.web.id/api/download/book-download?id=1661&format=pdf');
});

test('downloadBookFormat: كتاب أرشيف يُرسل رابط archive.org المباشر، والناقص صيغة يرد بالخطأ', async () => {
  clearBookCache();
  const files = { result: [{ name: 'book.epub', format: 'EPUB' }] };
  const sent = [];
  const replies = [];
  const ctx = {
    fetchImpl: async () => jsonRes(files),
    reply: async (text) => { replies.push(text); return null; },
    outbound: { send: async (jid, content) => { sent.push(content); return { key: { id: 'x' } }; } },
    jid: 'g@g.us'
  };
  const id = encodeArchiveId('someid');
  await downloadBookFormat(ctx, id, 'epub');
  assert.equal(sent.length, 1);
  assert.ok(sent[0].document.url.startsWith('https://archive.org/download/someid/'));
  await downloadBookFormat(ctx, id, 'pdf');
  assert.equal(sent.length, 1);
  assert.ok(replies.length === 1 && replies[0].includes('غير متاحة'));
});

test('.كتاب: أمر pick يعرض البطاقة من الذاكرة (بعد نتيجة أرشيف)', async () => {
  clearBookCache();
  const cmd = yuki11026Commands.find((c) => c.id === 'bookDownload');
  let panel = null;
  const ctx = {
    rest: `pick ${encodeArchiveId('Alkamil_Fi_Tarikh')}`,
    reply: async () => null,
    panel: async (title, lines, opts) => { panel = { title, lines, opts }; return null; },
    fetchImpl: async () => jsonRes({ response: { docs: [{ identifier: 'Alkamil_Fi_Tarikh', title: 'الكامل في التاريخ', creator: 'ابن الأثير' }] } })
  };
  // أولًا البحث ليمتلئ الكاش
  await searchBooks({ ...ctx, rest: '', replyList: null }, 'الكامل في التاريخ');
  await cmd.run(ctx);
  assert.ok(panel);
  assert.ok(panel.opts.buttons.length === 3);
  assert.ok(panel.opts.buttons[0].id.startsWith('book:ia-'));
});
