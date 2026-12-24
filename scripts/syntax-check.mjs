import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const roots = ['src', 'test', 'scripts'];
const files = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else if (entry.name.endsWith('.mjs') || entry.name.endsWith('.js')) files.push(p);
  }
}

for (const r of roots) if (fs.existsSync(r)) walk(r);

let bad = 0;
for (const f of files) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (err) {
    bad += 1;
    console.error(`✗ ${f}\n${err.stderr?.toString() || err.message}`);
  }
}
if (bad === 0) console.log(`✓ فحص الصياغة نجح لـ ${files.length} ملفًا`);
else process.exit(1);
