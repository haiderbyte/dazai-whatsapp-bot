const fs = require('fs');
const file = 'test/missions-1110.test.js';
let s = fs.readFileSync(file, 'utf8');
const oldLine = "test('1.11.0: شراء الأدوات يطبّق آثارها على بيانات العضو', async () => {\n  const { dir, economy } = tmpStore();\n  try {\n    const now = Date.UTC(2026, 11, 28, 9, 0, 0);";
const newLine = "test('1.11.0: شراء الأدوات يطبّق آثارها على بيانات العضو', async () => {\n  const { dir, economy } = tmpStore();\n  try {\n    const now = Date.now() - 60 * 1000;";
if (!s.includes(oldLine)) throw new Error('line not found');
s = s.replace(oldLine, newLine);
fs.writeFileSync(file, s);
console.log('fixed');
