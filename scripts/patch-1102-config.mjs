import fs from 'node:fs';
const ops = [
  {
    "file": "src/config.js",
    "find": "export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');\n",
    "replace": "export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');\n\n/** رقم المالك الافتراضي (بصيغة دولية بأرقام لاتينية) — يُستخدم إذا كانت قائمة المالكين فارغة */\nexport const DEFAULT_OWNERS = Object.freeze(['967778668253']);\n\n"
  },
  {
    "file": "src/config.js",
    "find": "  // المالكون: نقبل أي صيغة (+967…، 967…، 00967…، أرقام عربية) ونخزّن الأرقام فقط\n  if (!Array.isArray(cfg.owners)) cfg.owners = [];\n  cfg.owners = [...new Set(cfg.owners.map((o) => canonicalPhone(o)).filter((o) => o.length >= 6 && o.length <= 16))];\n",
    "replace": "  // المالكون: نقبل أي صيغة عند القراءة (+967…، 967…، 00967…، أرقام عربية)\n  // ونخزّنها دائمًا أرقامًا لاتينية بصيغة دولية (967...)؛ وإن كانت فارغة فالمالك الافتراضي محمد\n  if (!Array.isArray(cfg.owners)) cfg.owners = [];\n  cfg.owners = [...new Set(cfg.owners.map((o) => canonicalPhone(o)).filter((o) => o.length >= 6 && o.length <= 16))];\n  if (cfg.owners.length === 0) cfg.owners = [...DEFAULT_OWNERS];\n"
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