import fs from 'fs';
const s = fs.readFileSync(new URL('../src/i18n.ts', import.meta.url), 'utf8');
const start = s.indexOf('const EN_STRINGS');
const end = s.indexOf('export function getLanguageOption');
const block = s.slice(start, end);
const keys = [...block.matchAll(/^\s*([A-Za-z0-9_]+):/gm)].map((x) => x[1]);
console.log(keys.length);
console.log(keys.join('\n'));
