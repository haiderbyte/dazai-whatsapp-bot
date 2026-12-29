/**
 * ملف: test/providers.test.js
 * اختبارات المزوّدات الاحتياطية: ترجمة Google العامة وصوت Google TTS،
 *         ومزوّدات تحميل Stellar Labs (1.7.0)؛ الدردشة والصورة والبحث بلا
 *         مزوّد عام، مع Worker محمد كمسار أساسي.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ProviderHub,
  ALL_PROVIDERS,
  defaultProvidersConfig,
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

test('المزوّدات الباقية: ترجمة Google وصوت Google + تحميل Stellar', () => {
  const ids = Object.keys(ALL_PROVIDERS).sort();
  assert.deepEqual(ids, ['google-free', 'google-tts', 'nezuko-tts', 'stellar-instagram', 'stellar-pinterest', 'stellar-tiktok']);
  const stellarIds = ['stellar-tiktok', 'stellar-instagram', 'stellar-pinterest'];
  for (const [id, p] of Object.entries(ALL_PROVIDERS)) {
    assert.equal(p.id, id, `معرّف غير مطابق: ${id}`);
    if (stellarIds.includes(id)) {
      assert.equal(p.source, `https://api.stellarwa.xyz/dl/${p.platform}`, `مصدر Stellar غير مطابق: ${id}`);
      assert.equal(p.media, p.platform);
      assert.equal(p.needsKey, true);
    } else if (id === 'nezuko-tts') {
      // 1.12.1: مصدر صوت nezuko (بطلب المالك)
      assert.match(p.source, /^https:\/\/api\.nezuko-wa\.web\.id\//, `مصدر nezuko غير مطابق: ${id}`);
    } else {
      assert.match(p.source, /^https:\/\/github\.com\/GataNina-Li\/GataBot-MD\//, `مصدر ناقص: ${id}`);
    }
    assert.ok(p.reliability && p.reliability.length > 5, `ملاحظة موثوقية ناقصة: ${id}`);
    assert.ok(p.base.startsWith('https://'), `قاعدة غير آمنة: ${id}`);
    assert.equal(typeof p.build, 'function');
  }
  const def = defaultProvidersConfig();
  assert.deepEqual(def.translate, ['google-free']);
  assert.deepEqual(def.tts, ['nezuko-tts', 'google-tts']);
  assert.deepEqual(def.chat, []);
  assert.deepEqual(def.image, []);
  assert.deepEqual(def.download, ['stellar-tiktok', 'stellar-instagram', 'stellar-pinterest']);
  assert.deepEqual(def.search, []);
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

test('الدردشة والصورة والتحميل والبحث: بلا مزوّد شغّال يعطي خطأ واضحًا', async () => {
  const hub = new ProviderHub({ enabled: true }, { fetchImpl: async () => jsonRes({}), env: {} });
  await assert.rejects(() => hub.chat([{ role: 'user', content: 'مرحبا' }]), (e) => e.code === 'no_provider');
  await assert.rejects(() => hub.generateImage('قطة'), (e) => e.code === 'no_provider');
  await assert.rejects(
    () => hub.download({ url: 'https://youtu.be/x', kind: 'youtube-video' }),
    (e) => e.code === 'no_provider'
  );
  await assert.rejects(() => hub.webSearch('صنعاء'), (e) => e.code === 'no_provider');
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

test('AIClient: Worker محمد أولًا، وإن فشل بلا مزوّد دردشة يظهر خطأ الـ Worker', async () => {
  let workerUp = true;
  const fake = async (url) => {
    if (url.includes('worker.test')) {
      if (!workerUp) return jsonRes({ error: 'down' }, 500);
      return jsonRes({ response: 'من الوركر' });
    }
    throw new Error('unexpected ' + url);
  };
  const ai = new AIClient(
    {
      enabled: true,
      baseUrl: 'https://worker.test',
      temperature: 0.4,
      maxTokens: 600,
      providers: { enabled: true }
    },
    { fetchImpl: fake, env: {} }
  );
  assert.equal(await ai.chat([{ role: 'user', content: 'مرحبا' }]), 'من الوركر');
  workerUp = false;
  await assert.rejects(() => ai.chat([{ role: 'user', content: 'مرحبا' }]), (e) => e.code === 'upstream');
});

test('AIClient: الترجمة ترجع لمزوّد Google العام عند فشل Worker', async () => {
  const fake = async (url) => {
    if (url.includes('worker.test')) return jsonRes({}, 500);
    if (url.includes('translate.googleapis.com')) return jsonRes([[['Hello', 'مرحبًا', null, null, 10]], null, 'ar']);
    throw new Error('unexpected ' + url);
  };
  const ai = new AIClient(
    { enabled: true, baseUrl: 'https://worker.test', providers: { enabled: true, translate: ['google-free'] } },
    { fetchImpl: fake, env: {} }
  );
  assert.equal(await ai.translate('مرحبًا'), 'Hello');
});

test('AIClient: التحميل يفشل برسالة عدم توفر واضحة', async () => {
  const ai = new AIClient(
    { enabled: true, baseUrl: '', providers: { enabled: true } },
    { fetchImpl: async () => jsonRes({}), env: {} }
  );
  await assert.rejects(
    () => ai.download({ url: 'https://fb.watch/abc', kind: 'facebook' }),
    (err) => err.code === 'download_unavailable'
  );
});

test('لا مفاتيح خاصة منسوخة من مستودع GataBot', () => {
  const providersSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'lib', 'providers.js'), 'utf8');
  assert.ok(!/pplx-/.test(providersSrc), 'لا مفاتيح Perplexity');
  assert.ok(!/sk-proj/.test(providersSrc), 'لا مفاتيح OpenAI');
  assert.ok(!/c2stcHJvai/.test(providersSrc), 'لا مفاتيح OpenAI مشفّرة base64');
  assert.ok(!/GATA_/.test(providersSrc), 'لا مفاتيح GATA_* قديمة');
  const cfgExample = fs.readFileSync(path.join(__dirname, '..', 'config', 'config.example.json'), 'utf8');
  assert.ok(!/pplx-|sk-proj|GATA_/.test(cfgExample));
});

test('بناء نص الدردشة من الرسائل', () => {
  const text = promptFromMessages([
    { role: 'system', content: 'نظام' },
    { role: 'user', content: 'سؤال' }
  ]);
  assert.ok(text.includes('نظام'));
  assert.ok(text.includes('المستخدم: سؤال'));
});
