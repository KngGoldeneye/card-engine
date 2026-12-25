import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import { cardsFromSales } from '../js/sales.js';

const SITE = 'https://knggoldeneye.github.io';
const env = { ALLOWED_ORIGINS: SITE, CARDSIGHT_API_KEY: 'secret-key' };
const ask = (path, origin = SITE, vars = env) =>
  worker.fetch(new Request(`https://w.dev${path}`, { headers: origin ? { Origin: origin } : {} }), vars, { waitUntil() {} });

const result = (over = {}) => ({
  title: 'Cooper Flagg Silver RC', price: 100, date: '2026-12-01T10:00:00Z', source: 'ebay', listing_type: 'auction',
  url: 'https://www.ebay.com/itm/1', image_url: 'https://i.ebayimg.com/images/g/x/s-l225.jpg', parallel_name: 'Silver',
  matched_card: { card_id: 'c1', name: 'Cooper Flagg', number: '201', set: { year: '2025', release: 'Topps Chrome', name: 'Base' } }, ...over,
});
const fake = (status, body) => {
  const calls = [];
  globalThis.fetch = async (url, options) => { calls.push({ url: String(url), options }); return Response.json(body, { status }); };
  return calls;
};

test('worker refuses other sites, short searches and a missing key', async () => {
  const calls = fake(200, { results: [] });
  assert.equal((await ask('/sales?q=cooper', 'https://evil.example')).status, 403);
  assert.equal((await ask('/sales?q=cooper', null)).status, 403);
  assert.equal((await ask('/sales?q=c')).status, 400);
  assert.equal((await ask('/sales?q=cooper', SITE, { ALLOWED_ORIGINS: SITE })).status, 503);
  assert.equal((await ask('/sales?q=cooper', SITE, { ...env, LIMIT: { limit: async () => ({ success: false }) } })).status, 429);
  assert.equal(calls.length, 0);
});

test('worker asks for completed sales and never leaks the key', async () => {
  const calls = fake(200, { results: [result(), result({ price: 0 })] });
  const text = await (await ask('/sales?q=Cooper%20%20Flagg')).text();
  assert.match(calls[0].url, /q=cooper\+flagg&listing_type=auction/);
  assert.equal(calls[0].options.headers['X-API-Key'], 'secret-key');
  assert.ok(!text.includes('secret-key'));
  assert.deepEqual(JSON.parse(text).sales.map((s) => [s.price, s.date, s.card.set]), [[100, '2026-12-01', '2025 Topps Chrome Base']]);
});

test('worker reports a used-up allowance and failures', async () => {
  fake(429, {}); assert.equal((await ask('/sales?q=cooper')).status, 429);
  fake(500, {}); assert.equal((await ask('/sales?q=cooper')).status, 502);
});

test('sales become one card per grade, with history', async () => {
  const psa = { company_name: 'PSA', grade_value: '10' };
  fake(200, { results: [result(), result({ price: 120, date: '2026-12-10' }), result({ price: 900, date: '2026-12-11' }), result({ price: 500, grade: psa }),
    result({ title: 'Someone Else', matched_card: null })] });
  const { sales } = await (await ask('/sales?q=cooper')).json();
  const cards = cardsFromSales(sales, 'cooper flagg');
  assert.deepEqual(cards.map((c) => [c.name, c.rarity, c.prices[0][1], c.count]), [['Cooper Flagg, Silver', 'Ungraded', 120, 3], ['Cooper Flagg, Silver', 'PSA 10', 500, 1]]);
  assert.deepEqual(cards[0].history.Ungraded.map((p) => p.price), [100, 120, 900]);
  assert.match(cards[0].large, /s-l500/);
});
