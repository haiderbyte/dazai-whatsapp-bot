// Temporary script: applies the 1.9.0 package (deleted after running).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const payload = JSON.parse(
  zlib.gunzipSync(Buffer.from(fs.readFileSync('.github/apply-190.b64', 'utf8').trim(), 'base64')).toString('utf8')
);
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

for (const [rel, b64] of Object.entries(payload.upserts || {})) {
  const data = Buffer.from(b64, 'base64');
  fs.mkdirSync(path.dirname(rel), { recursive: true });
  fs.writeFileSync(rel, data);
}
for (const [rel, ops] of Object.entries(payload.edits || {})) {
  let text = fs.readFileSync(rel, 'utf8');
  for (const [oldText, newText] of ops) {
    const idx = text.indexOf(oldText);
    if (idx === -1) throw new Error(`package mismatch: missing block in ${rel}`);
    text = text.slice(0, idx) + newText + text.slice(idx + oldText.length);
  }
  fs.writeFileSync(rel, text);
}
if (payload.runDocs) {
  await import(pathToFileURL(path.resolve(payload.runDocs)).href);
}
for (const rel of payload.deletes || []) {
  fs.rmSync(rel, { recursive: true, force: true });
}
let bad = 0;
for (const [rel, hash] of Object.entries(payload.hashes || {})) {
  if (!fs.existsSync(rel) || sha(fs.readFileSync(rel)) !== hash) {
    console.error(`hash mismatch: ${rel}`);
    bad += 1;
  }
}
if (bad) process.exit(1);
console.log('applied 1.9.0 package');
