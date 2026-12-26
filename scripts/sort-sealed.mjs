// Moves boxes and packs that an earlier build filed as cards into data/sealed/.
// It changes nothing when the data is already sorted, and downloads nothing.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { bestPrice } from '../js/search.js';
import { rowType } from '../js/sealed.js';

const read = async (file) => JSON.parse(await readFile(file, 'utf8').catch(() => '[]'));
const priceOf = (row) => bestPrice({ prices: row[5] }) ?? 0;
const top = (rows) => [...new Map(rows.map((r) => [r[6], r])).values()].sort((a, b) => priceOf(b) - priceOf(a)).slice(0, 200);

const moved = new Map();
for (const file of await readdir('data/search')) {
  const rows = await read(`data/search/${file}`);
  const boxes = rows.filter((r) => rowType(r[0], r[3], r[4])).map((r) => [...r.slice(0, 4), rowType(r[0], r[3], r[4]), ...r.slice(5)]);
  if (!boxes.length) continue;
  for (const r of boxes) moved.set(r[6], r);
  const known = await read(`data/sealed/search/${file}`);
  const have = new Set(known.map((r) => r[6]));
  await writeFile(`data/sealed/search/${file}`, JSON.stringify([...known, ...boxes.filter((r) => !have.has(r[6]))]));
  await writeFile(`data/search/${file}`, JSON.stringify(rows.filter((r) => !rowType(r[0], r[3], r[4]))));
}
if (moved.size) {
  for (const file of await readdir('data/top')) {
    await writeFile(`data/top/${file}`, JSON.stringify((await read(`data/top/${file}`)).filter((r) => !moved.has(r[6]))));
    const id = file.replace('.json', '');
    const boxes = [...moved.values()].filter((r) => id === 'all' || String(r[1]) === id);
    await writeFile(`data/sealed/top/${file}`, JSON.stringify(top([...await read(`data/sealed/top/${file}`), ...boxes])));
  }
}
console.log(`${moved.size} boxes and packs moved out of the cards`);
