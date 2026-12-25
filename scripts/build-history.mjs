// Builds data/history/ from TCGCSV's price archive. Each day is downloaded once and
// kept in .history/, which the workflow saves between runs. Needs 7-Zip.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import { historyDates, SHARD } from '../js/history.js';

const AGENT = { headers: { 'User-Agent': 'CardEngine/1.0' } };
// Same non-card categories as build-data.mjs, but Magic stays in.
const SKIP = new Set(['4', '5', '6', '8', '9', '11', '12', '14', '15', '22', '29', '31', '32', '33', '34', '35',
  '39', '40', '41', '42', '43', '44', '45', '46', '49', '50', '51', '52', '56', '69', '70', '82']);

const latest = (await (await fetch('https://tcgcsv.com/last-updated.txt', AGENT)).text()).trim().slice(0, 10);
if (!/^\d{4}-\d\d-\d\d$/.test(latest)) throw new Error('Could not read the latest price date');
const wanted = historyDates(latest);
await mkdir('.history', { recursive: true });

async function download(date) {
  const res = await fetch(`https://tcgcsv.com/archive/tcgplayer/prices-${date}.ppmd.7z`, { ...AGENT, signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`answered ${res.status}`);
  const box = `.history/tmp-${date}`;
  await mkdir(box, { recursive: true });
  try {
    await writeFile(`${box}/day.7z`, Buffer.from(await res.arrayBuffer()));
    execFileSync('7z', ['x', '-y', `-o${box}`, `${box}/day.7z`], { stdio: 'ignore' });
    const prices = {};
    for (const category of await readdir(`${box}/${date}`)) {
      if (SKIP.has(category)) continue;
      for (const group of await readdir(`${box}/${date}/${category}`)) {
        const { results } = JSON.parse(await readFile(`${box}/${date}/${category}/${group}/prices`, 'utf8'));
        for (const p of results) if (p.marketPrice) prices[`${p.productId}|${p.subTypeName}`] = p.marketPrice;
      }
    }
    if (!Object.keys(prices).length) throw new Error('no prices inside');
    await writeFile(`.history/${date}.json.gz`, gzipSync(JSON.stringify(prices)));
  } finally {
    await rm(box, { recursive: true, force: true });
  }
}

const saved = new Set((await readdir('.history')).filter((f) => f.endsWith('.json.gz')).map((f) => f.slice(0, 10)));
for (const date of wanted.filter((d) => !saved.has(d))) {
  try {
    await download(date);
    saved.add(date);
    console.log('added', date);
  } catch (error) { console.warn(`skipped ${date}: ${error.message}`); }
  await new Promise((r) => setTimeout(r, 250));
}
for (const date of saved) if (!wanted.includes(date)) await rm(`.history/${date}.json.gz`);

const dates = wanted.filter((d) => saved.has(d));
const all = new Map();
for (const [i, date] of dates.entries()) {
  const day = JSON.parse(gunzipSync(await readFile(`.history/${date}.json.gz`)));
  for (const [key, price] of Object.entries(day)) {
    if (!all.has(key)) all.set(key, new Float32Array(dates.length));
    all.get(key)[i] = price;
  }
}
const shards = new Map();
for (const [key, prices] of all) {
  const [id, finish] = key.split('|');
  const n = Math.floor(id / SHARD);
  if (!shards.has(n)) shards.set(n, {});
  (shards.get(n)[id] ??= {})[finish] = Array.from(prices, (p) => Number(p.toFixed(2)));
}
await rm('data/history', { recursive: true, force: true });
await mkdir('data/history', { recursive: true });
for (const [n, cards] of shards) await writeFile(`data/history/${n}.json`, JSON.stringify(cards));
await writeFile('data/history/dates.json', JSON.stringify(dates));
console.log(`${all.size} price histories over ${dates.length} dates, ${dates[0]} to ${dates.at(-1)}`);
