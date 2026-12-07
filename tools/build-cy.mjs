// Builds cy.js (the Welsh text the site loads when someone picks Cymraeg) from:
//   i18n/cy/*.json   English -> Welsh, one object per file, keys exactly as the site shows them
//   i18n/cy-rules.js pattern rules for text with numbers, names and dates
// Run from the repo root: node tools/build-cy.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const dir = 'i18n/cy';
const T = {}, from = {};
let clash = 0;
for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
  const o = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
  for (const [k, v] of Object.entries(o)) {
    if (typeof v !== 'string') throw new Error(`${f}: value for "${k}" is not text`);
    const key = k.replace(/\s+/g, ' ').trim();
    if (key !== k) throw new Error(`${f}: key has extra spaces: "${k}"`);
    if (Object.prototype.hasOwnProperty.call(T, key) && T[key] !== v) {
      console.error(`Clash: "${key}"\n  ${from[key]}: ${T[key]}\n  ${f}: ${v}`); clash++;
    }
    T[key] = v; from[key] = f;
    const ph = s => (s.match(/\{\/?\d+\/?\}/g) || []).sort().join(',');
    if (ph(key) !== ph(v)) throw new Error(`${f}: placeholders differ for "${key}"`);
  }
}
if (clash) throw new Error(`${clash} clashing translations`);
const rules = readFileSync('i18n/cy-rules.js', 'utf8');
const out = `/* LectureLift in Welsh. Built by tools/build-cy.mjs from i18n/cy/*.json and i18n/cy-rules.js. Do not edit by hand. */
(function(){
${rules}
window.LL_CY={t:${JSON.stringify(T)},r:R};
if(window.__cyReady) window.__cyReady();
})();
`;
writeFileSync('cy.js', out);
console.log(`cy.js: ${Object.keys(T).length} entries, ${(out.length / 1024).toFixed(0)} KB`);
