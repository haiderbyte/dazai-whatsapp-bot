import fs from 'node:fs';
const ops = [
  {
    "file": "test/config.test.js",
    "find": "import { deepMerge, validateConfig, redactConfig } from '../src/config.js';",
    "replace": "import fs from 'node:fs';\nimport path from 'node:path';\nimport { fileURLToPath } from 'node:url';\nimport { deepMerge, validateConfig, redactConfig } from '../src/config.js';"
  },
  {
    "file": "test/config.test.js",
    "append": "\ntest('المالك الافتراضي 967778668253 والقراءة العربية تتحول للتخزين اللاتيني', () => {\n  const def = validateConfig({ ai: { baseUrl: 'https://example.com' } });\n  assert.deepEqual(def.owners, ['967778668253']);\n\n  const mixed = validateConfig({\n    ai: { baseUrl: 'https://example.com' },\n    owners: [\n      '+٩٦٧ ٧٧٨ ٦٦٨ ٢٥٣',\n      '٠٠٩٦٧٧٧٨٦٦٨٢٥٣',\n      ' 967778668253 ',\n      '967778668253:12@s.whatsapp.net'\n    ]\n  });\n  assert.deepEqual(mixed.owners, ['967778668253']);\n\n  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');\n  const example = JSON.parse(fs.readFileSync(path.join(root, 'config', 'config.example.json'), 'utf8'));\n  assert.deepEqual(example.owners, ['967778668253']);\n  assert.ok(example.owners.every((o) => /^[0-9]+$/.test(o)), 'المالكون يُخزَّنون أرقامًا لاتينية فقط');\n});\n"
  },
  {
    "file": "test/owner-detect.test.js",
    "append": "\ntest('كشف المالك من كل الصيغ المطلوبة والمقارنة دايمًا بالأرقام اللاتينية الدولية', () => {\n  const formats = [\n    '967778668253',\n    '+967778668253',\n    '00967778668253',\n    '٩٦٧٧٧٨٦٦٨٢٥٣',\n    '٠٠٩٦٧٧٧٨٦٦٨٢٥٣',\n    '۹۶۷۷۷۸۶۶۸۲۵۳',\n    '967 778 668 253',\n    '+٩٦٧ ٧٧٨ ٦٦٨ ٢٥٣',\n    '967778668253@s.whatsapp.net',\n    '967778668253:12@s.whatsapp.net'\n  ];\n  for (const f of formats) {\n    assert.equal(isOwner(['967778668253'], [f]), true, `فشل القبول: ${f}`);\n    assert.equal(isOwner([f], ['967778668253@s.whatsapp.net']), true, `فشل التطبيع: ${f}`);\n  }\n  assert.equal(canonicalPhone('٠٠٩٦٧٧٧٨٦٦٨٢٥٣'), PHONE);\n  assert.equal(canonicalPhone('+٩٦٧٧٧٨٦٦٨٢٥٣:7@s.whatsapp.net'), PHONE);\n});\n"
  }
];
for (const op of ops) {
  let s = fs.readFileSync(op.file, 'utf8');
  if (op.append) s += op.append;
  else {
    const i = s.indexOf(op.find);
    if (i < 0) throw new Error('missing chunk in ' + op.file);
    if (s.indexOf(op.find, i + 1) >= 0) throw new Error('duplicate chunk in ' + op.file);
    s = s.slice(0, i) + op.replace + s.slice(i + op.find.length);
  }
  fs.writeFileSync(op.file, s);
  console.log('patched', op.file);
}