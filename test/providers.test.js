/**
 * ملف: test/providers.test.js
 * اختبارات مزوّدات الذكاء والأدوات الاحتياطية (المستوحاة من GataBot-MD):
 *         ترتيب المحاولة والاحتياط عند فشل مزوّد، حلّ المفاتيح، الترجمة،
 *         توليد الصور، التحميل، الصوت، وأنه لا مفاتيح خاصة منسوخة.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ProviderHub,
  PUBLIC_SAMPLE_KEYS,
  ALL_PROVIDERS,
  splitText,
  promptFromMessages
} from '../src/lib/providers.js';
import { AIClient, detectArabic, buildTranslateToPrompt } from '../src/lib/ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function jsonRes(obj, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => obj
  };
}

function bufRes(buf, mime) {
  return {
    ok: true,
    status: 200,
    headers: { get: (h) => (h === 'content-type' ? mime : null) },
    arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  };
}

test('فهرس المزوّدات: مصادر GataBot-MD وروابط https', () => {
  const ids = Object.keys(ALL_PROVIDERS);
  assert.ok(ids.length >= 15);
  for (const [id, p] of Object.entries(ALL_PROVIDERS)) {
    assert.equal(p.id, id, `معرّف غير مطابق: ${id}`);
    assert.match(p.source, /^https:\/\/github\.com\/GataNina-Li\/GataBot-MD\//, `مصدر ناقص: ${id}`);
    assert.ok(p.reliability && p.reliability.length > 5, `ملاحظة موثوقية ناقصة: ${id}`);
    assert.ok(p.base.startsWith('https://'), `قاعدة غير آمنة: ${id}`);
    assert.equal(typeof p.build, 'function');
  }
});

test('الدردشة: يجرّب بالترتيب ويتخطى المزوّد الفاشل', async () => {
  const calls = [];
  const fake = async (url) => {
    calls.push(url);
    if (url.includes('starlights')) return jsonRes({ error: 'down' }, 500);
    if (url.includes('delirius')) return jsonRes({ gpt: 'أهلًا من المزوّد' });
    throw new Error('unexpected');
  };
  const hub = new ProviderHub(
    { enabled: true, chat: ['starlight-gemini', 'delirius-gptweb'], timeoutMs: 5000 },
    { fetchImpl: fake, env: {} }
  );
  const out = await hub.chat([
    { role: 'system', content: 'نظام' },
    { role: 'user', content: 'مرحبًا' }
  ]);
  assert.equal(out.text, 'أهلًا من المزوّد');
  assert.equal(out.provider, 'delirius-gptweb');
  assert.equal(calls.length, 2);
  assert.ok(calls[0].includes('starlights'));
  assert.ok(calls[1].includes('delirius'));
});

test('حلّ المفاتيح: البيئة ثم الإعدادات ثم المفتاح العام من GataBot', () => {
  const withEnv = new ProviderHub(
    { keys: { lolhuman: 'cfg-key' } },
    { fetchImpl: async () => jsonRes({}), env: { GATA_LOLHUMAN_KEY: 'env-key' } }
  );
  assert.equal(withEnv.key('lolhuman'), 'env-key');
  const withCfg = new ProviderHub({ keys: { lolhuman: 'cfg-key' } }, { fetchImpl: async () => jsonRes({}), env: {} });
  assert.equal(withCfg.key('lolhuman'), 'cfg-key');
  const withDefault = new ProviderHub({}, { fetchImpl: async () => jsonRes({}), env: {} });
  assert.equal(withDefault.key('lolhuman'), PUBLIC_SAMPLE_KEYS.lolhuman);
  assert.equal(withDefault.key('لا_يوجد'), '');
});

test('الترجمة: Google العامة المجانية وتحليل ردها', async () => {
  const fake = async (url) => {
    assert.ok(url.includes('translate.googleapis.com'));
    assert.ok(url.includes('tl=en'));
    return jsonRes([[['Hello', 'مرحبًا', null, null, 10]], null, 'ar']);
  };
  const hub = new ProviderHub({ enabled: true, translate: ['google-free'] }, { fetchImpl: fake, env: {} });
  const out = await hub.translate('مرحبًا', { to: 'en' });
  assert.equal(out.text, 'Hello');
  assert.equal(out.provider, 'google-free');
  assert.equal(detectArabic('مرحبًا'), true);
  assert.equal(detectArabic('hello'), false);
  assert.ok(buildTranslateToPrompt('en').content.includes('الإنجليزية'));
});

test('توليد الصور: يرجع Buffer بصيغة صورة من eliasar', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
  const fake = async (url) => {
    assert.ok(url.includes('eliasar'));
    return bufRes(png, 'image/png');
  };
  const hub = new ProviderHub({ enabled: true, image: ['eliasar-text2img'] }, { fetchImpl: fake, env: {} });
  const out = await hub.generateImage('قطة فضائية');
  assert.equal(out.mime, 'image/png');
  assert.equal(Buffer.compare(out.buffer, png), 0);
});

test('التحميل: فيسبوك يختار 1080p من dorratz', async () => {
  const fake = async () =>
    jsonRes([
      { resolution: '720p (SD)', url: 'https://v.example/sd.mp4' },
      { resolution: '1080p', url: 'https://v.example/hd.mp4' }
    ]);
  const hub = new ProviderHub({ enabled: true, download: ['dorratz-facebook'] }, { fetchImpl: fake, env: {} });
  const out = await hub.download({ url: 'https://fb.watch/abc', kind: 'facebook' });
  assert.equal(out.url, 'https://v.example/hd.mp4');
  assert.equal(out.provider, 'dorratz-facebook');
  assert.equal(out.media, 'facebook');
});

test('الصوت: تقسيم النص الطويل وجمع أجزاء MP3', async () => {
  let calls = 0;
  const fake = async () => {
    calls += 1;
    return bufRes(Buffer.from('MP3DATA'), 'audio/mpeg');
  };
  const hub = new ProviderHub({ enabled: true, tts: ['google-tts'] }, { fetchImpl: fake, env: {} });
  const out = await hub.tts('مرحبًا '.repeat(80), { lang: 'ar' });
  assert.ok(calls >= 2, 'يجب تقسيم النص الطويل');
  assert.equal(out.buffer.length, calls * 7);
  assert.equal(out.mime, 'audio/mpeg');
  assert.equal(out.provider, 'google-tts');
  assert.deepEqual(splitText('hello world', 5, 3), ['hello', 'world']);
});

test('AIClient: Worker محمد أولًا ثم مزوّدات GataBot عند الفشل', async () => {
  const calls = [];
  let workerUp = true;
  const fake = async (url) => {
    calls.push(url);
    if (url.includes('worker.test')) {
      if (!workerUp) return jsonRes({ error: 'down' }, 500);
      return jsonRes({ response: 'من الوركر' });
    }
    if (url.includes('starlights')) return jsonRes({ result: 'من المزوّد' });
    throw new Error('unexpected ' + url);
  };
  const ai = new AIClient(
    {
      enabled: true,
      baseUrl: 'https://worker.test',
      temperature: 0.4,
      maxTokens: 600,
      providers: { enabled: true, chat: ['starlight-gemini'] }
    },
    { fetchImpl: fake, env: {} }
  );
  assert.equal(await ai.chat([{ role: 'user', content: 'مرحبا' }]), 'من الوركر');
  workerUp = false;
  assert.equal(await ai.chat([{ role: 'user', content: 'مرحبا' }]), 'من المزوّد');
  assert.ok(calls[0].includes('worker.test'));
  assert.ok(calls.some((u) => u.includes('starlights')));
});

test('AIClient: الترجمة ترجع لمزوّد الترجمة العام عند فشل Worker', async () => {
  const fake = async (url) => {
    if (url.includes('worker.test')) return jsonRes({}, 500);
    if (url.includes('translate.googleapis.com')) return jsonRes([[['Hello', 'مرحبًا', null, null, 10]], null, 'ar']);
    throw new Error('unexpected ' + url);
  };
  const ai = new AIClient(
    { enabled: true, baseUrl: 'https://worker.test', providers: { enabled: true, translate: ['google-free'], chat: [] } },
    { fetchImpl: fake, env: {} }
  );
  assert.equal(await ai.translate('مرحبًا'), 'Hello');
});

test('AIClient: تحميل يفشل برمز واضح عند فشل كل المزوّدات', async () => {
  const fake = async () => jsonRes({}, 500);
  const ai = new AIClient(
    { enabled: true, baseUrl: '', providers: { enabled: true, download: ['dorratz-facebook'] } },
    { fetchImpl: fake, env: {} }
  );
  await assert.rejects(
    () => ai.download({ url: 'https://fb.watch/abc', kind: 'facebook' }),
    (err) => err.code === 'download_failed'
  );
});

test('لا مفاتيح خاصة منسوخة من مستودع GataBot', () => {
  const providersSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'providers.js'), 'utf8');
  assert.ok(!/pplx-/.test(providersSrc), 'لا مفاتيح Perplexity');
  assert.ok(!/sk-proj/.test(providersSrc), 'لا مفاتيح OpenAI');
  assert.ok(!/c2stcHJvai/.test(providersSrc), 'لا مفاتيح OpenAI مشفّرة base64');
  const cfgExample = fs.readFileSync(path.join(__dirname, '..', 'config', 'config.example.json'), 'utf8');
  assert.ok(!/pplx-|sk-proj/.test(cfgExample));
  for (const key of Object.values(PUBLIC_SAMPLE_KEYS)) {
    assert.ok(!/pplx|sk-/.test(key), `مفتاح غير عام: ${key}`);
  }
});

test('بناء نص الدردشة من الرسائل', () => {
  const text = promptFromMessages([
    { role: 'system', content: 'نظام' },
    { role: 'user', content: 'سؤال' }
  ]);
  assert.ok(text.includes('نظام'));
  assert.ok(text.includes('المستخدم: سؤال'));
});
