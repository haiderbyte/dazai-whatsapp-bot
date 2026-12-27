/**
 * ملف: test/quote-arabic.test.js
 * اختبارات 1.10.21: أمر «.قول» يعرض اقتباسًا عربيًا فقط — يترجم اقتباس
 *                  Dazai API إلى العربية عبر /api/translate، وإن فشلت
 *                  الترجمة يرجع لعبارات دفتر دزاري العربية.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import { isArabicText, translateToArabic } from '../src/plugins/quotes.js';

function jsonRes(obj, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => obj,
    text: async () => JSON.stringify(obj)
  };
}

function makeCtx(fetchImpl) {
  const calls = [];
  const ctx = {
    cfg: {
      prefixes: ['.'],
      botName: 'دزاري',
      dazaiApiUrl: 'https://dazai-api.vercel.app',
      limits: { maxMessageLength: 3500 }
    },
    env: {},
    jid: 'chat@s.whatsapp.net',
    sender: 'owner@s.whatsapp.net',
    isOwner: true,
    msg: { key: { id: 'm1' } },
    args: [],
    rest: '',
    fetchImpl,
    reply: async (text, opts) => calls.push({ type: 'text', text, opts }),
    panel: async (title, lines, opts) => {
      calls.push({ type: 'panel', title, lines, opts });
      return { title, lines };
    },
    outbound: { send: async () => {}, typing: async () => {} },
    logger: { warn: () => {}, debug: () => {} }
  };
  return { ctx, calls };
}

test('isArabicText يميز العربي عن الإنجليزي', () => {
  assert.equal(isArabicText('العلم نور'), true);
  assert.equal(isArabicText('Knowledge is light'), false);
  assert.equal(isArabicText(''), false);
  assert.equal(isArabicText(null), false);
});

test('translateToArabic يترجم الإنجليزي عبر Dazai API ويقبل العربي فقط', async () => {
  const urls = [];
  const { ctx } = makeCtx(async (url) => {
    urls.push(String(url));
    return jsonRes({ ok: true, data: { translatedText: 'العلم نور' } });
  });
  assert.equal(await translateToArabic(ctx, 'Knowledge is light'), 'العلم نور');
  assert.ok(urls[0].includes('/api/translate?'));
  assert.ok(urls[0].includes('to=ar'));

  const unchanged = makeCtx(async () => jsonRes({ ok: true, data: { translatedText: 'Still English' } }));
  assert.equal(await translateToArabic(unchanged.ctx, 'Still English'), null);

  assert.equal(await translateToArabic(ctx, 'نص عربي'), 'نص عربي');
});

test('.قول: اقتباس Dazai API الإنجليزي يُترجم للعربية ويبقى المصدر Dazai API', async () => {
  const reg = buildRegistry();
  const urls = [];
  const { ctx, calls } = makeCtx(async (url) => {
    const u = String(url);
    urls.push(u);
    if (u.includes('/api/quote')) {
      return jsonRes({ ok: true, data: { text: 'Stay hungry, stay foolish.', author: 'Steve Jobs' } });
    }
    if (u.includes('/api/translate')) {
      if (u.includes('Steve')) {
        return jsonRes({ ok: true, data: { translatedText: 'ستيف جوبز' } });
      }
      return jsonRes({ ok: true, data: { translatedText: 'ابقَ جائعًا، ابقَ أحمق.' } });
    }
    return jsonRes({ ok: false, error: { code: 'not_found', message: 'x' } }, 404);
  });
  await reg.findById('quote').run(ctx);
  const panel = calls[0];
  assert.equal(panel.type, 'panel');
  assert.equal(panel.opts.footer, 'المصدر: Dazai API');
  const joined = panel.lines.join('\n');
  assert.ok(joined.includes('ابقَ جائعًا'));
  assert.ok(joined.includes('ستيف جوبز'));
  assert.equal(/[A-Za-z]/.test(joined), false);
  assert.ok(urls.some((u) => u.includes('/api/quote')));
  assert.ok(urls.some((u) => u.includes('/api/translate')));
});

test('.قول: لو الترجمة فشلت أو رجعت غير عربية يعرض من دفتر دزاري', async () => {
  const reg = buildRegistry();
  const { ctx, calls } = makeCtx(async (url) => {
    const u = String(url);
    if (u.includes('/api/quote')) {
      return jsonRes({ ok: true, data: { text: 'Fortune favors the bold.', author: 'Virgil' } });
    }
    return jsonRes({ ok: false, error: { code: 'upstream_limit', message: 'limit' } }, 503);
  });
  await reg.findById('quote').run(ctx);
  const panel = calls[0];
  assert.equal(panel.type, 'panel');
  assert.ok(panel.opts.footer.includes('دفتر'));
  assert.equal(isArabicText(panel.lines[0]), true);
  assert.equal(/[A-Za-z]/.test(panel.lines.join('\n')), false);
});

test('.قول: اقتباس عربي جاهز من API يُعرض بلا ترجمة', async () => {
  const reg = buildRegistry();
  const urls = [];
  const { ctx, calls } = makeCtx(async (url) => {
    const u = String(url);
    urls.push(u);
    if (u.includes('/api/quote')) {
      return jsonRes({ ok: true, data: { text: 'في التأني السلامة.', author: 'Author' } });
    }
    return jsonRes({ ok: true, data: { translatedText: 'مؤلف' } });
  });
  await reg.findById('quote').run(ctx);
  const panel = calls[0];
  assert.equal(panel.opts.footer, 'المصدر: Dazai API');
  assert.ok(panel.lines[0].includes('في التأني السلامة'));
  assert.ok(urls.every((u) => !u.includes('/api/translate?text=' + encodeURIComponent('في التأني السلامة.'))));
});
