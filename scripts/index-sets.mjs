// Builds set checklists and typing suggestions from the day's card files.
// It downloads nothing.
//   data/sets/index.json     [[id, game, set name, number of cards], ...]
//   data/sets/<id>.json      the rows of one set
//   data/names/<xx>.json     card names whose first word starts with those letters
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { bestPrice, words } from '../js/search.js';

const read = async (file) => JSON.parse(await readFile(file, 'utf8'));
const rows = new Map();
for (const file of await readdir('data/search')) for (const r of await read(`data/search/${file}`)) rows.set(r[6], r);
if (rows.size < 100) throw new Error('No cards to index');

const sets = new Map();
const names = new Map();
for (const r of rows.values()) {
  const key = `${r[1]}|${r[2]}`;
  if (!sets.has(key)) sets.set(key, []);
  sets.get(key).push(r);
  // "Charizard ex - 199/165 (Special)" is suggested as "Charizard ex".
  const name = r[0].replace(/\s*[([].*$/, '').replace(/\s-\s+[\w/-]*\d[\w/-]*\s*$/, '').trim();
  const first = words(name)[0];
  if (!first || first.length < 2 || name.length > 60 || /^(code card|art card|token)\b/i.test(name)) continue;
  const at = first.slice(0, 2);
  if (!names.has(at)) names.set(at, new Map());
  const list = names.get(at);
  list.set(name, (list.get(name) ?? 0) + 1 + Math.log10(1 + (bestPrice({ prices: r[5] }) ?? 0)));
}

for (const folder of ['data/sets', 'data/names']) { await rm(folder, { recursive: true, force: true }); await mkdir(folder, { recursive: true }); }
const order = (n) => { const m = String(n).match(/(\d+)/); return m ? Number(m[1]) : 1e9; };
const index = [];
for (const [key, list] of sets) {
  if (list.length < 3) continue;
  const id = createHash('sha1').update(key).digest('hex').slice(0, 10);
  list.sort((a, b) => order(a[3]) - order(b[3]) || String(a[3]).localeCompare(String(b[3])) || a[0].localeCompare(b[0]));
  index.push([id, list[0][1], list[0][2], list.length]);
  await writeFile(`data/sets/${id}.json`, JSON.stringify(list));
}
index.sort((a, b) => a[2].localeCompare(b[2]));
await writeFile('data/sets/index.json', JSON.stringify(index));
for (const [at, list] of names) await writeFile(`data/names/${at}.json`, JSON.stringify([...list].sort((a, b) => b[1] - a[1]).slice(0, 1500).map(([n]) => n)));
console.log(`${index.length} sets, ${names.size} name lists, ${rows.size} cards`);
