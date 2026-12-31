import fs from 'fs';
const s = fs.readFileSync(new URL('../src/i18n.ts', import.meta.url), 'utf8');
function grab(name) {
  const start = s.indexOf(`const ${name}`);
  const brace = s.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}') {
      depth--;
      if (depth === 0) return s.slice(brace, i + 1);
    }
  }
  throw new Error(name);
}
const en = Function(`return ${grab('EN_STRINGS')}`)();
fs.writeFileSync(new URL('../scripts/en.json', import.meta.url), JSON.stringify(en, null, 2));
console.log(Object.keys(en).length);
