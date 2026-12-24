import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import { listingQuery, relevant, summarize } from '../js/ebay.js';

const SITE = 'https://knggoldeneye.github.io';
const env = { ALLOWED_ORIGINS: SITE, EBAY_CLIENT_ID: 'id', EBAY_CLIENT_SECRET: 'secret' };
const ask = (path, origin = SITE, vars = env) =>
  worker.fetch(new Request(`https://w.dev${path}`, { headers: origin ? { Origin: origin } : {} }), vars);

const item = (over = {}) => ({
  itemId: '1', title: 'Charizard 4/102', price: { value: '300.00', currency: 'USD' }, conditionId: '4000', condition: 'Ungraded',
  shippingOptions: [{ shippingCost: { value: '5.00' } }], itemWebUrl: 'https://www.ebay.com/itm/1', seller: { username: 'someone' }, ...over,
});

function fakeEbay(items) {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return String(url).includes('oauth2')
      ? Response.json({ access_token: 'tok', expires_in: 7200 })
      : Response.json({ itemSummaries: items });
  };
  return calls;
}

test('worker refuses other sites, bad searches and missing keys', async () => {
  fakeEbay([]);
  assert.equal((await ask('/search?q=charizard&kind=game', 'https://evil.example')).status, 403);
  assert.equal((await ask('/search?q=charizard&kind=game', null)).status, 403);
  assert.equal((await ask('/search?q=c&kind=game')).status, 400);
  assert.equal((await ask('/search?q=charizard&kind=constructor')).status, 400);
  assert.equal((await ask('/search?q=charizard&kind=game', SITE, { ALLOWED_ORIGINS: SITE })).status, 503);
  const limited = { ...env, LIMIT: { limit: async () => ({ success: false }) } };
  assert.equal((await ask('/search?q=charizard&kind=game', SITE, limited)).status, 429);
});

test('worker returns trimmed listings, signs in once and leaks nothing', async () => {
  const calls = fakeEbay([item(), item({ itemId: '2', shippingOptions: undefined }), item({ itemId: '3', price: { value: '1', currency: 'EUR' } })]);
  const res = await ask('/search?q=charizard&kind=sports');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), SITE);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  const text = await res.text();
  assert.ok(!/secret|tok|someone/.test(text));
  const { items } = JSON.parse(text);
  assert.deepEqual(items.map((i) => [i.id, i.price, i.shipping]), [['1', 300, 5], ['2', 300, null]]);
  assert.equal(calls.filter((c) => c.url.includes('oauth2')).length, 1);
  assert.equal(calls.filter((c) => c.url.includes('item_summary')).length, 2);
});

test('worker reports an eBay failure', async () => {
  globalThis.fetch = async () => new Response('no', { status: 500 });
  assert.equal((await ask('/search?q=charizard&kind=game')).status, 502);
});

test('listings are searched and matched by name and number', () => {
  const card = { name: 'Charizard - 004/102 (Holo)', number: '004/102', set: 'Base Set', gameName: 'Pokémon' };
  assert.equal(listingQuery(card), 'Charizard 004/102 Pokémon');
  const titles = ['Charizard 4/102 Base Set Holo', 'Charizard 11/108 Evolutions', 'Charizard 4/102 PROXY card', 'Blastoise 4/102'];
  assert.deepEqual(relevant(titles.map((title) => ({ title })), card).map((i) => i.title), [titles[0]]);
});

test('asking prices include known shipping', () => {
  assert.deepEqual(summarize([{ price: 10, shipping: 5 }, { price: 12, shipping: null }, { price: 40, shipping: 0 }]), { count: 3, low: 12, middle: 15 });
  assert.equal(summarize([]), null);
});
