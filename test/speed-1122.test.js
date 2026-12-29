/**
 * ملف: test/speed-1122.test.js
 * اختبارات 1.12.2:
 *  - حل رابط إنستغرام المختصر (/share/XXXX) إلى الرابط الرسمي /reel/<code>/ قبل نداء الـAPI
 *    (واجهات nezuko ترفض /share/ بـ400)
 *  - أول نجاح من عدة مصادر متوازية + كاش للرابط المتكرر (رد ثانٍ فوري بلا شبكة)
 *  - أمر .تحميل يقبل الرابط في نص الرسالة أو في رسالة مردود عليها
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveInstagramLink,
  instagramShortcode,
  fetchInstagram,
  clearDownloadCache,
  NEZUKO_INSTAGRAM_API
} from '../src/plugins/downloads.js';
import { yuki11026Commands, clearAllMediaCache } from '../src/plugins/yuki-11026.js';

function jsonRes(obj, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => obj, text: async () => JSON.stringify(obj), url: '' };
}

const IG_SAMPLE = {
  success: true,
  type: 'reel',
  caption: 'تماماً 🤍',
  author: { username: 'rabaa.alh' },
  items: [{ kind: 'video', download_url: 'https://cdn.insta/reel.mp4' }]
};

const SHARE_HTML = `<!doctype html><html><head>
<link rel="canonical" href="https://www.instagram.com/reel/Dhh0ji9hWme/" />
</head><body>
<a href="https://www.instagram.com/rabaa.alh/reel/Dhh0ji9hWme/">reel</a>
<a href="https://www.instagram.com/rabaa.alh/p/DgYO7C4jTff/">more</a>
</body></html>`;

test('1.12.2: instagramShortcode يستخرج النوع والكود فقط من الروابط الرسمية', () => {
  assert.deepEqual(instagramShortcode('https://www.instagram.com/reel/Dhh0ji9hWme/'), { type: 'reel', code: 'Dhh0ji9hWme' });
  assert.deepEqual(instagramShortcode('https://instagram.com/p/DgYO7C4jTff/?igsh=1'), { type: 'p', code: 'DgYO7C4jTff' });
  assert.equal(instagramShortcode('https://www.instagram.com/share/Ge90BC_Hv'), null);
});

test('1.12.2: resolveInstagramLink يحوّل /share/Ge90BC_Hv إلى /reel/Dhh0ji9hWme/', async () => {
  clearDownloadCache();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return { ok: true, status: 200, url: String(url), text: async () => SHARE_HTML, json: async () => ({}) };
  };
  const out = await resolveInstagramLink('https://www.instagram.com/share/Ge90BC_Hv', { fetchImpl });
  assert.equal(out, 'https://www.instagram.com/reel/Dhh0ji9hWme/');
  assert.equal(calls.length, 1);
  // الكاش: النداء الثاني بلا شبكة
  const out2 = await resolveInstagramLink('https://www.instagram.com/share/Ge90BC_Hv', { fetchImpl });
  assert.equal(out2, out);
  assert.equal(calls.length, 1);
  // الرابط الرسمي يرجع كما هو بلا أي طلب
  const out3 = await resolveInstagramLink('https://www.instagram.com/reel/Dhh0ji9hWme/', { fetchImpl });
  assert.equal(out3, 'https://www.instagram.com/reel/Dhh0ji9hWme/');
  assert.equal(calls.length, 1);
});

test('1.12.2: fetchInstagram على رابط /share/ يمرّر الرابط الرسمي للـAPI ويكاش النتيجة', async () => {
  clearDownloadCache();
  const apiUrls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('/share/')) return { ok: true, status: 200, url: u, text: async () => SHARE_HTML, json: async () => ({}) };
    apiUrls.push(u);
    if (u.startsWith(NEZUKO_INSTAGRAM_API)) {
      assert.ok(u.includes(encodeURIComponent('https://www.instagram.com/reel/Dhh0ji9hWme/')));
      return jsonRes(IG_SAMPLE);
    }
    return jsonRes({ success: false });
  };
  const out = await fetchInstagram('https://www.instagram.com/share/Ge90BC_Hv', { fetchImpl });
  assert.equal(out.video, 'https://cdn.insta/reel.mp4');
  assert.ok(apiUrls.some((u) => u.startsWith(NEZUKO_INSTAGRAM_API)));
  const before = apiUrls.length;
  const out2 = await fetchInstagram('https://www.instagram.com/share/Ge90BC_Hv', { fetchImpl });
  assert.equal(out2.video, out.video);
  assert.equal(apiUrls.length, before, 'المرة الثانية من الكاش بلا شبكة');
});

test('1.12.2: fetchInstagram لا ينتظر المصدر المتعطّل — أول مصدر يرد يكفي', async () => {
  clearDownloadCache();
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.startsWith(NEZUKO_INSTAGRAM_API)) return jsonRes(IG_SAMPLE);
    // المصادر الأخرى معلّقة للأبد (تحاكي خدمة ميتة)
    return new Promise(() => {});
  };
  const started = Date.now();
  const out = await fetchInstagram('https://www.instagram.com/reel/Dhh0ji9hWme/', { fetchImpl, timeoutMs: 5000 });
  assert.equal(out.video, 'https://cdn.insta/reel.mp4');
  assert.ok(Date.now() - started < 2000);
});

function makeCtx(over = {}) {
  const calls = [];
  const ctx = {
    cfg: { prefixes: ['.'], botName: 'دزاري' },
    jid: 'g1@g.us',
    groupId: 'g1@g.us',
    sender: '967711111111@s.whatsapp.net',
    mentions: [],
    args: [],
    rest: '',
    reply: async (text) => {
      calls.push({ type: 'reply', text: String(text) });
      return text;
    },
    panel: async (title, lines) => {
      calls.push({ type: 'panel', title, lines: lines || [] });
      return true;
    },
    outbound: {
      send: async (_jid, content) => {
        calls.push({ type: 'send', content });
        return null;
      },
      typing: async () => {}
    },
    ...over
  };
  return { ctx, calls };
}

test('1.12.2: .تحميل يقبل الرابط من رسالة مردود عليها ويعمل على رابط /share/', async () => {
  clearDownloadCache();
  clearAllMediaCache();
  const cmd = yuki11026Commands.find((c) => c.id === 'download');
  assert.ok(cmd);
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('/share/')) return { ok: true, status: 200, url: u, text: async () => SHARE_HTML, json: async () => ({}) };
    if (u.startsWith(NEZUKO_INSTAGRAM_API)) return jsonRes(IG_SAMPLE);
    return jsonRes({ success: false });
  };
  const { ctx, calls } = makeCtx({
    rest: '',
    quoted: { extendedTextMessage: { text: 'شوف هذا https://www.instagram.com/share/Ge90BC_Hv' } },
    fetchImpl
  });
  await cmd.run(ctx);
  const sent = calls.find((c) => c.type === 'send');
  assert.ok(sent, 'أُرسل الفيديو');
  assert.equal(sent.content.video.url, 'https://cdn.insta/reel.mp4');
});
