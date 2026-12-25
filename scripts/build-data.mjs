// Builds data/ from TCGCSV, a daily mirror of TCGplayer's catalogue and prices.
// Magic cards are left out, because the site asks Scryfall for them. Its sealed
// products are kept.
import { mkdir, writeFile } from 'node:fs/promises';
import { shardKeys, bestPrice } from '../js/search.js';
import { sealedType } from '../js/sealed.js';

const API = 'https://tcgcsv.com/tcgplayer';
// Supplies, miniatures, books, comics and other non-card categories.
const MAGIC = 1;
const SKIP = new Set([4, 5, 6, 8, 9, 11, 12, 14, 15, 22, 29, 31, 32, 33, 34, 35,
  39, 40, 41, 42, 43, 44, 45, 46, 49, 50, 51, 52, 56, 69, 70, 82]);
const only = process.env.CATEGORIES?.split(',').map(Number); // for a quick local build
const TOP = 200;
const WORKERS = 4;
let failures = 0;
let requests = 0;
let nextSlot = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// TCGCSV asks for 100 ms between requests, so all workers share one queue.
async function turn() {
  const at = Math.max(Date.now(), nextSlot);
  nextSlot = at + 100;
  await sleep(at - Date.now());
}

/** Returns null when TCGCSV has no such file. */
async function get(path) {
  for (let attempt = 1; ; attempt++) {
    try {
      await turn();
      requests++;
      const res = await fetch(`${API}/${path}`, { headers: { 'User-Agent': 'CardEngine/1.0' }, signal: AbortSignal.timeout(60000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`${res.status} ${path}`);
      return (await res.json()).results;
    } catch (error) {
      if (attempt === 4) throw error;
      await sleep(attempt * 2000);
    }
  }
}

function rowsFor(categoryId, group, products, prices) {
  const byProduct = new Map();
  for (const p of prices) {
    // Market price comes from real sales. The mid price does not: one joke
    // listing can make a common card look like it costs $200,000.
    const value = p.marketPrice;
    if (!value) continue;
    if (!byProduct.has(p.productId)) byProduct.set(p.productId, []);
    byProduct.get(p.productId).push([p.subTypeName, value]);
  }
  return products.flatMap((product) => {
    const extra = Object.fromEntries((product.extendedData ?? []).map((e) => [e.name, e.value]));
    const loose = extra.Number !== undefined || extra.Rarity !== undefined;
    const type = loose ? '' : sealedType(product.name);
    if (loose ? categoryId === MAGIC : !type) return [];
    if (!loose) extra.Rarity = type;
    return [[product.name, categoryId, group.name, extra.Number ?? '', extra.Rarity ?? '',
      byProduct.get(product.productId) ?? [], product.productId]];
  });
}

// When TCGCSV last pulled prices from TCGplayer: the real age of the data.
const stamp = await fetch('https://tcgcsv.com/last-updated.txt', { headers: { 'User-Agent': 'CardEngine/1.0' } });
const updated = new Date((await stamp.text()).trim().replace(/([+-]\d\d)(\d\d)$/, '$1:$2')).toISOString();

const categories = (await get('categories'))
  .filter((c) => !SKIP.has(c.categoryId) && (!only || only.includes(c.categoryId)));
const shards = new Map();
const sealedShards = new Map();
const overallSealed = [];
const games = [];
const overall = [];
const priceOf = (row) => bestPrice({ prices: row[5] }) ?? 0;
const top = (rows) => [...rows].sort((a, b) => priceOf(b) - priceOf(a)).slice(0, TOP);

await mkdir('data/search', { recursive: true });
await mkdir('data/top', { recursive: true });
await mkdir('data/sealed/search', { recursive: true });
await mkdir('data/sealed/top', { recursive: true });

for (const category of categories) {
  const id = category.categoryId;
  const all = [];
  const queue = (await get(`${id}/groups`)) ?? [];
  await Promise.all(Array.from({ length: WORKERS }, async () => {
    for (let group; (group = queue.shift());) {
      try {
        const [products, prices] = await Promise.all([
          get(`${id}/${group.groupId}/products`), get(`${id}/${group.groupId}/prices`)]);
        all.push(...rowsFor(id, group, products ?? [], prices ?? []));
      } catch (error) {
        failures++;
        console.warn('skipped set:', error.message);
      }
    }
  }));
  if (!all.length) continue;
  // Sealed products are the rows without a card number and with a type we set.
  const isSealed = (r) => r[3] === '' && r[4] !== '' && sealedType(r[0]) === r[4];
  const sealed = all.filter(isSealed);
  const rows = all.filter((r) => !isSealed(r));
  if (id !== MAGIC) games.push([id, category.displayName]);
  for (const [list, index] of [[rows, shards], [sealed, sealedShards]]) {
    for (const row of list) {
      // Codes such as OP05-119 can be searched too.
      const code = /^[a-z]{2}/i.test(row[3]) ? row[3] : '';
      for (const key of shardKeys(`${row[0]} ${code}`)) {
        if (!index.has(key)) index.set(key, []);
        index.get(key).push(row);
      }
    }
  }
  const best = top(rows);
  overall.push(...best);
  if (id !== MAGIC) await writeFile(`data/top/${id}.json`, JSON.stringify(best));
  const bestSealed = top(sealed);
  overallSealed.push(...bestSealed);
  await writeFile(`data/sealed/top/${id}.json`, JSON.stringify(bestSealed));
  console.log(`${category.displayName}: ${rows.length} cards, ${sealed.length} sealed`);
}

// Do not publish a half-empty site over a good one.
if (!games.length || failures > requests * 0.02) throw new Error(`Too many failures: ${failures}`);

for (const [key, rows] of shards) await writeFile(`data/search/${key}.json`, JSON.stringify(rows));
for (const [key, rows] of sealedShards) await writeFile(`data/sealed/search/${key}.json`, JSON.stringify(rows));
await writeFile('data/sealed/top/all.json', JSON.stringify(top(overallSealed)));
games.sort((a, b) => a[1].localeCompare(b[1]));
await writeFile('data/top/all.json', JSON.stringify(top(overall)));
await writeFile('data/games.json', JSON.stringify({ updated, games }));
console.log(`Done: ${games.length} games, ${shards.size} index files, ${requests} requests, ${failures} sets skipped.`);
