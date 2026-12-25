import fs from 'node:fs';
const b64 = fs.readFileSync(new URL('./fix-data.b64', import.meta.url), 'utf8').trim();
const fixes = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
let n = 0;
for (const [file, oldLine, newLine] of fixes) {
  const p = new URL('../' + file, import.meta.url);
  let s = fs.readFileSync(p, 'utf8');
  if (s.includes(oldLine)) {
    s = s.replace(oldLine, newLine);
    fs.writeFileSync(p, s);
    n += 1;
  } else if (!s.includes(newLine)) {
    throw new Error('line not found: ' + file + ' ' + oldLine.slice(0, 40));
  }
}
fs.rmSync(new URL('./fix-data.b64', import.meta.url), { force: true });
fs.rmSync(new URL('./one-shot-fix.mjs', import.meta.url), { force: true });
fs.rmSync(new URL('../.github/workflows/one-shot-fix.yml', import.meta.url), { force: true });
console.log('fixed lines:', n);
