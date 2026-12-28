/**
 * ملف: test/upload-hosts-11027.test.js
 * 1.10.27: .لرابط يجرّب سيرفرات رفع مجانية بالترتيب (adofiles ثم fare ثم
 * catbox ثم uguu) ويعيد الرابط والحجم واسم السيرفر. السيرفرات من tourl في YukiBot-MD.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRegistry } from '../src/commands/index.js';
import {
  uploadCommands,
  uploadToHosts,
  uploadToAdoFiles,
  uploadToFare,
  uploadToUguu,
  ADO_APIS,
  FARE_API,
  UGUU_API,
  CATBOX_API,
  UPLOAD_HOSTS,
  formatBytes
} from '../src/plugins/upload.js';

test('1.10.27: .لرابط/.رفع مسجّلان وترتيب السيرفرات صحيح', () => {
  const reg = buildRegistry();
  assert.equal(reg.findByName('لرابط').id, 'uploadLink');
  assert.equal(reg.findByName('رفع').id, 'uploadLink');
  assert.deepEqual([...UPLOAD_HOSTS], ['adofiles', 'fare', 'catbox', 'uguu']);
});

test('1.10.27: uploadToAdoFiles يرسل JSON base64 ويرجع data.url', async () => {
  const calls = [];
  const url = await uploadToAdoFiles(Buffer.from('hello'), {
    filename: 'a.jpg',
    fetchImpl: async (u, init) => {
      calls.push({ u, init });
      return { ok: true, status: 200, json: async () => ({ data: { url: 'https://cdn.adoolab.xyz/files/a.jpg' } }) };
    }
  });
  assert.equal(url, 'https://cdn.adoolab.xyz/files/a.jpg');
  assert.equal(calls[0].u, ADO_APIS);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.filename, 'a.jpg');
  assert.equal(body.data, Buffer.from('hello').toString('base64'));
  assert.equal(body.expiration, 'never');
});

test('1.10.27: uploadToFare وuploadToUguu يقرآن publicUrl/url من رد JSON', async () => {
  const fareUrl = await uploadToFare(Buffer.from('x'), {
    filename: 'f.jpg',
    mimetype: 'image/jpeg',
    fetchImpl: async (u, init) => {
      assert.equal(u, FARE_API);
      assert.ok(init.body.get('file'));
      return { ok: true, status: 200, json: async () => ({ file: { publicUrl: 'https://u.fare.ink/f.jpg' } }) };
    }
  });
  assert.equal(fareUrl, 'https://u.fare.ink/f.jpg');

  const uguuUrl = await uploadToUguu(Buffer.from('x'), {
    filename: 'u.jpg',
    mimetype: 'image/jpeg',
    fetchImpl: async (u, init) => {
      assert.equal(u, UGUU_API);
      assert.ok(init.body.get('files[]'));
      return { ok: true, status: 200, json: async () => ({ files: [{ url: 'https://uguu.se/u.jpg' }] }) };
    }
  });
  assert.equal(uguuUrl, 'https://uguu.se/u.jpg');
});

test('1.10.27: uploadToHosts ينتقل للسيرفر التالي عند الفشل ويعيد اسم الفائز', async () => {
  const seen = [];
  const out = await uploadToHosts(Buffer.from('data'), {
    filename: 'a.jpg',
    mimetype: 'image/jpeg',
    fetchImpl: async (u) => {
      seen.push(u);
      if (u === ADO_APIS) return { ok: false, status: 500 };
      if (u === FARE_API) throw new Error('timeout');
      if (u === CATBOX_API) return { ok: true, status: 200, text: async () => 'https://files.catbox.moe/c.jpg' };
      return { ok: false, status: 500 };
    }
  });
  assert.equal(out.server, 'catbox');
  assert.equal(out.link, 'https://files.catbox.moe/c.jpg');
  assert.deepEqual(seen, [ADO_APIS, FARE_API, CATBOX_API]);

  const onlyUguu = await uploadToHosts(Buffer.from('data'), {
    server: 'uguu',
    fetchImpl: async (u) => {
      assert.equal(u, UGUU_API);
      return { ok: true, status: 200, json: async () => ({ files: [{ url: 'https://uguu.se/z.jpg' }] }) };
    }
  });
  assert.equal(onlyUguu.server, 'uguu');

  await assert.rejects(
    () => uploadToHosts(Buffer.from('data'), { fetchImpl: async () => ({ ok: false, status: 503 }) }),
    (err) => {
      assert.match(err.message, /all_upload_hosts_failed/);
      assert.equal(err.errors.length, 4);
      return true;
    }
  );
});

function uploadCtx(fetchImpl, extra = {}) {
  const panels = [];
  return {
    panels,
    ctx: {
      jid: 'c@s.whatsapp.net',
      quoted: { imageMessage: { mimetype: 'image/jpeg' } },
      quotedRaw: { imageMessage: { mimetype: 'image/jpeg' } },
      quotedId: 'Q1',
      args: [],
      rest: '',
      downloadMedia: async () => ({ buffer: Buffer.from('1234567890'), tooBig: false, mimetype: 'image/jpeg' }),
      fetchImpl,
      logger: { warn() {} },
      panel: async (title, lines) => panels.push({ title, lines }),
      reply: async (text) => panels.push({ text }),
      ...extra
    }
  };
}

test('1.10.27: .لرابط يستخدم أول سيرفر شغّال ويعرض الرابط والحجم والسيرفر', async () => {
  const cmd = uploadCommands[0];
  const t = uploadCtx(async (u) => {
    if (u === ADO_APIS) return { ok: false, status: 502 };
    if (u === FARE_API) return { ok: true, status: 200, json: async () => ({ file: { publicUrl: 'https://u.fare.ink/ok.jpg' } }) };
    throw new Error('should not reach later hosts');
  });
  await cmd.run(t.ctx);
  const joined = t.panels[0].lines.join('\n');
  assert.ok(joined.includes('https://u.fare.ink/ok.jpg'));
  assert.ok(joined.includes(formatBytes(10)));
  assert.ok(joined.includes('fare'));
});

test('1.10.27: .لرابط يرد برسالة عربية واضحة عند فشل كل السيرفرات', async () => {
  const cmd = uploadCommands[0];
  const t = uploadCtx(async () => ({ ok: false, status: 503 }));
  await cmd.run(t.ctx);
  assert.ok(t.panels[0].text.includes('تعذّر الرفع على كل السيرفرات'));
});

test('1.10.27: .لرابط يرفض اسم سيرفر غير معروف', async () => {
  const cmd = uploadCommands[0];
  const t = uploadCtx(async () => ({ ok: true, status: 200 }), { args: ['nope'] });
  await cmd.run(t.ctx);
  assert.ok(t.panels[0].text.includes('سيرفر غير معروف'));
});
