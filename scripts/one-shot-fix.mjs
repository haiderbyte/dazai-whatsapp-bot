import fs from 'node:fs';
const dir = new URL('./fix-parts/', import.meta.url);
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.b64')).sort();
const b64 = files.map((f) => fs.readFileSync(new URL(f, dir), 'utf8').trim()).join('');
const fixes = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
const byFile = new Map();
for (const [file, idx, newLine] of fixes) {
  if (!byFile.has(file)) byFile.set(file, []);
  byFile.get(file).push([idx, newLine]);
}
let n = 0;
for (const [file, edits] of byFile) {
  const p = new URL('../' + file, import.meta.url);
  const lines = fs.readFileSync(p, 'utf8').split('\n');
  for (const [idx, newLine] of edits) {
    if (idx >= lines.length) throw new Error('idx out of range ' + file + ' ' + idx);
    lines[idx] = newLine;
    n += 1;
  }
  fs.writeFileSync(p, lines.join('\n'));
}
for (const f of files) fs.rmSync(new URL(f, dir), { force: true });
fs.rmSync(dir, { recursive: true, force: true });
fs.rmSync(new URL('./one-shot-fix.mjs', import.meta.url), { force: true });
fs.rmSync(new URL('../.github/workflows/one-shot-fix.yml', import.meta.url), { force: true });
console.log('fixed lines:', n);
