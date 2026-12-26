import fs from 'node:fs';
const ops = [
  {
    "file": "README.md",
    "find": "BOT_PHONE=967778668253    # رقم البوت نفسه (رقمك الشخصي مثلًا)\n```\n",
    "replace": "BOT_PHONE=967778668253    # رقم البوت نفسه (رقمك الشخصي مثلًا)\n```\n\nالمالك الافتراضي في `config/config.json` هو `967778668253`. أي صيغة تكتبها للمالك (`+967…`، `00967…`، أرقام عربية، أو JID فيه لاحقة جهاز) تُقرأ وتُقارن، لكنها تُخزَّن دائمًا أرقامًا لاتينية دولية مثل `967778668253`.\n\n"
  },
  {
    "file": "EXPLAIN.ar.md",
    "find": "| `config/config.json` | الجذر | `botName`، `prefixes`، `owners`، `phone`، `ai.*`، `image.*`، `economy.*` (`dailyCooldownMs`, `mineCooldownMs`, `gemValue`, `sellRate`…)، `groups.defaults.*`، `limits.*`، `dashboard.*` |\n",
    "replace": "| `config/config.json` | الجذر | `botName`، `prefixes`، `owners` (افتراضيًا `967778668253` بصيغة دولية لاتينية)، `phone`، `ai.*`، `image.*`، `economy.*` (`dailyCooldownMs`, `mineCooldownMs`, `gemValue`, `sellRate`…)، `groups.defaults.*`، `limits.*`، `dashboard.*` |\n"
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