import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import { renews } from '../js/limit.js';
import { addSports } from '../js/sport-of.js';
import { askHelper, atGrade, cardsFromSales, gradeOf, gradeOrder, gradesFrom, listingQuery, sameVersion, saleKey, sortListings } from '../js/sales.js';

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
  const busy = fake(429, {}); assert.equal((await ask('/sales?q=cooper')).status, 429);
  assert.equal(busy.filter((c) => !c.url.includes('subscription')).length, 2); // it waits and asks once more
  fake(500, {}); assert.equal((await ask('/sales?q=cooper')).status, 502);
});

test('sales become one card that starts ungraded and holds its grades', async () => {
  const psa = { company_name: 'PSA', grade_value: '10' };
  fake(200, { results: [result(), result({ price: 120, date: '2026-12-10' }), result({ price: 900, date: '2026-12-11' }), result({ price: 500, grade: psa }),
    result({ title: 'Someone Else', matched_card: null })] });
  const { sales } = await (await ask('/sales?q=cooper')).json();
  const cards = cardsFromSales(sales, 'cooper flagg');
  assert.deepEqual(cards.map((c) => [c.name, c.grade, c.prices[0][1], c.count]), [['Cooper Flagg, Silver', 'Ungraded', 120, 3]]);
  const graded = atGrade(cards[0], 'PSA 10');
  assert.deepEqual([graded.name, graded.grade, graded.prices[0][1], graded.count], ['Cooper Flagg, Silver', 'PSA 10', 500, 1]);
  assert.equal(atGrade(cards[0], 'PSA 1'), null);
  assert.deepEqual(cards[0].history.Ungraded.map((p) => p.price), [100, 120, 900]);
  assert.match(cards[0].large, /s-l500/);
});

test('differently worded listings of one card are joined, variants are not', () => {
  const key = (title) => saleKey({ title });
  assert.equal(key('2025-26 Topps Chrome Ultraviolet Cooper Flagg #UV-11 RC'), key('COOPER FLAGG 2025 TOPPS CHROME #UV11 ROOKIE ULTRA VIOLET'));
  const base = key('2024 Upper Deck Young Guns #451 Macklin Celebrini');
  assert.notEqual(base, key('2024 Upper Deck Young Guns #451 Macklin Celebrini Silver Foil'));
  assert.notEqual(base, key('2024 Upper Deck Young Guns #451 Macklin Celebrini 63/100'));
  assert.notEqual(base, key('2024 Upper Deck Young Guns #451 Macklin Celebrini PSA 10'));
});

test('grades are read from titles', () => {
  assert.equal(gradeOf({ title: 'Fleer Sticker #8 PSA 10 GEM MINT' }), 'PSA 10');
  assert.equal(gradeOf({ title: 'Jordan BGS Gem Mint 9.5' }), 'BGS 9.5');
  assert.equal(gradeOf({ title: 'Celebrini RC 10/100' }), 'Ungraded');
});

test('cards get their sport from titles, sets and the rest of the search', () => {
  const card = (title, set = '') => ({ found: [{ title }], set });
  const sports = (cards, query = 'x', sets) => addSports(cards, query, sets).map((c) => c.sport);
  assert.deepEqual(sports([card('Bo Jackson Royals RC'), card('Bo Jackson Raiders'), card('Bo Jackson 1/1')], 'bo jackson'), ['baseball', 'football', '']);
  assert.deepEqual(sports([card('Celebrini', '2024-25 Upper Deck The Cup Base Set'), card('Celebrini auto')], 'celebrini', { hockey: ['2024-upper-deck-the-cup'] }), ['hockey', 'hockey']);
  assert.deepEqual(sports([card('Magic Johnson 1980')], 'magic johnson'), ['']);
});

test('a failed search is tried again, a used-up allowance is not', async () => {
  const answers = (...list) => { let n = 0; globalThis.fetch = async () => { const a = list[n]; n += 1; if (!a) throw new Error('offline'); return Response.json({ sales: [] }, { status: a }); }; return () => n; };
  let calls = answers(502, 200);
  assert.deepEqual(await askHelper('x', 0), []);
  assert.equal(calls(), 2);
  calls = answers(429);
  await assert.rejects(askHelper('x', 0), (e) => e.limited);
  assert.equal(calls(), 1);
  answers(502, null);
  await assert.rejects(askHelper('x', 0));
});

test('worker asks for current eBay listings', async () => {
  const calls = fake(200, { results: [{ title: 'Charizard 4/102', price: 300, listing_type: 'fixed', source: 'ebay', url: 'https://x' }] });
  const body = await (await ask('/listings?q=charizard')).json();
  assert.match(calls[0].url, /marketplace\/search\?q=charizard&source=ebay/);
  assert.equal(body.sales[0].auction, false);
  assert.ok(body.asOf);
  assert.equal((await ask('/constructor?q=charizard')).status, 404);
});

test('listings are matched to the card and split by kind', () => {
  const card = { name: 'Charizard - 004/102 (Holo)', number: '004/102', set: 'Base Set', gameName: 'Pokémon' };
  assert.equal(listingQuery(card), 'Charizard 4/102');
  const l = (title, price, auction = false) => ({ title, price, auction, grade: null, date: null, url: 'https://e' });
  const { buy, groups, auctions } = sortListings([l('Charizard 4/102 Base Set', 300), l('Charizard 4/102 LP', 200), l('Charizard 4/102 PSA 9', 2000),
    l('Charizard 11/108', 5), l('Charizard 4/102 proxy', 2), l('Charizard 4/102 Celebrations Metal Card', 9), l('Charizard 4/102', 50, true)], card);
  assert.deepEqual(buy.map((x) => x.price), [200, 300, 2000]);
  assert.deepEqual(groups.map((g) => [g.label, g.count, g.low, g.middle]), [['Ungraded', 2, 200, 250], ['Graded', 1, 2000, 2000]]);
  assert.equal(auctions.length, 1);
});

test('a sports listing is matched by how earlier sellers described the card', () => {
  const found = [{ title: '2024 Upper Deck #451 Macklin Celebrini Young Guns PSA 10', grade: 'PSA 10' }];
  const card = { name: 'Macklin Celebrini', key: 'some-id||PSA 10', rarity: 'PSA 10', number: '451', found };
  const l = (title, price) => ({ title, price, grade: null, auction: false, date: null, url: 'https://e' });
  const { buy } = sortListings([l('2024-25 Upper Deck Macklin Celebrini #451 RC PSA 10 GEM', 2000), l('2024-25 Upper Deck Silver Foil Macklin Celebrini PSA 10 #451', 9000)], card);
  assert.deepEqual(buy.map((x) => x.price), [2000]);
});

test('special versions are not mixed with the ordinary card', () => {
  const gold = { name: 'Monkey.D.Luffy (119) (SP) (Gold)', set: 'OP11: A Fist of Divine Speed', rarity: 'SEC' };
  const plain = { name: 'Monkey.D.Luffy (119)', set: 'OP05', rarity: 'SEC' };
  assert.equal(sameVersion('Monkey.D.Luffy OP05-119 SEC NM', gold), false);
  assert.equal(sameVersion('Monkey D Luffy OP05-119 SP Gold OP11', gold), true);
  assert.equal(sameVersion('Monkey.D.Luffy OP05-119 SEC NM', plain), true);
  assert.equal(sameVersion('Monkey.D.Luffy OP05-119 Parallel Alt Art', plain), false);
  assert.equal(sameVersion('Luffy 119 Alternate Art', { ...plain, name: 'Luffy (119) (Alternate Art)' }), true);
});

test('graded sales of game cards are not taken for a sport', () => {
  const [card] = addSports([{ found: [{ title: 'Charizard 2000 Pokemon Lightning PSA 10' }], set: '' }], 'charizard psa 10');
  assert.deepEqual([card.sport, card.gameName], ['', 'Pokémon']);
});

test('grades are listed ungraded first, then PSA from the top', () => {
  assert.deepEqual(['BGS 9.5', 'PSA 9', 'Ungraded', 'PSA 10', 'BGS 10'].sort(gradeOrder), ['Ungraded', 'PSA 10', 'PSA 9', 'BGS 10', 'BGS 9.5']);
});

test('a card sold only graded starts at its best grade, without the grade in its name', () => {
  const s = (title) => ({ title, price: 10, date: '2026-12-01', grade: null, card: null, url: null, image: null });
  const [card] = cardsFromSales([s('2024 Upper Deck Celebrini #451 PSA 9'), s('2024 Upper Deck #451 Celebrini PSA 10')], 'celebrini');
  assert.deepEqual([card.grade, Object.keys(card.grades).length], ['PSA 10', 2]);
  assert.ok(!/PSA/.test(card.name));
});

test('graded prices for a game card come only from that card', () => {
  const card = { name: 'Charizard', number: '004/102', set: 'Base Set', gameName: 'Pokémon', rarity: 'Holo Rare' };
  const s = (title, price) => ({ title, price, date: '2026-12-01', grade: null, card: null, url: 'https://e', image: null });
  const grades = gradesFrom([s('Charizard 4/102 Base Set PSA 9', 2000), s('Charizard 4/102 PSA 9', 2200), s('Charizard 4/102 raw', 300), s('Charizard 4/102 Celebration PSA 10', 464), s('2021 Charizard 4/102 PSA 10', 400), s('Charizard 11/108 PSA 9', 40), s('Charizard 4/102 1st Edition PSA 9', 30000)], card);
  assert.deepEqual(Object.entries(grades).map(([g, i]) => [g, i.count, i.prices[0][1]]), [['PSA 9', 2, 2100]]);
});

test('slabs without a number and signed copies are not called ungraded', () => {
  assert.equal(gradeOf({ title: '1979 Topps Gretzky #18 CGC AUTH' }), 'Authentic');
  assert.equal(gradeOf({ title: 'Griffey Signed 1989 Upper Deck #1 PSA/DNA AUTO' }), 'Signed');
  assert.equal(gradeOf({ title: '2024 SP Authentic Celebrini Auto', card: { set: '2024 SP Authentic Autographs' } }), 'Ungraded');
  assert.equal(gradeOf({ title: '2024 SP Authentic #184 Celebrini' }), 'Ungraded');
});

test('a plainly worded listing joins the card the service knows', () => {
  const known = { id: 'g1', name: 'Ken Griffey Jr.', number: '1', set: '1989 Upper Deck Base Set' };
  const s = (title, card = null) => ({ title, card, price: 90, date: '2026-12-01', grade: null, url: null, image: null });
  const cards = cardsFromSales([s('1989 Upper Deck Ken Griffey Jr #1', known), s('Upper Deck 1989 Ken Griffey Jr. RC Seattle Mariners #1 Star Rookie Card'), s('1989 Upper Deck Ken Griffey Jr NICE LOOKING CARD'),
    s('1989 Upper Deck Ken Griffey Jr Error Jimmy Key back'), s('1989 Upper Deck Ken Griffey Jr #1 5/10')], 'griffey');
  assert.deepEqual(cards.map((c) => c.count), [3, 1, 1]);
});

test('game card searches keep codes whole and use few words', () => {
  assert.equal(listingQuery({ name: 'Blue-Eyes White Dragon', number: 'LOB-001', set: 'Legend', gameName: 'Yu-Gi-Oh!' }), 'Blue Eyes White Dragon LOB-001');
  assert.equal(listingQuery({ name: 'Lightning Bolt', number: '161', set: 'Limited Edition Alpha', gameName: 'Magic' }), 'Lightning Bolt alpha');
  assert.equal(listingQuery({ name: 'Elsa - Spirit of Winter (Enchanted)', number: '207/204', set: 'x', gameName: 'Lorcana' }), 'lorcana Elsa 207');
});

test('1st Edition grades are kept apart when a card has both', () => {
  const card = { name: 'Blue-Eyes White Dragon', number: 'LOB-001', set: 'LOB', gameName: 'Yu-Gi-Oh!', rarity: 'Ultra Rare', prices: [['1st Edition', 900], ['Unlimited', 90]] };
  const s = (title, price) => ({ title, price, date: '2026-12-01', grade: null, card: null, url: null, image: null });
  assert.deepEqual(Object.keys(gradesFrom([s('Blue-Eyes White Dragon LOB-001 1st Edition PSA 8', 5000), s('Blue-Eyes White Dragon LOB-001 PSA 8', 400)], card)).sort(gradeOrder), ['PSA 8', '1st Edition PSA 8']);
});

test('Lorcana sales match by character and number, or by subtitle', () => {
  const card = { name: 'Anna - Ice Breaker (Enchanted)', number: '227/204', set: 'Winterspell', gameName: 'Lorcana', rarity: 'Enchanted', prices: [] };
  const s = (title) => ({ title, price: 100, date: '2026-12-01', grade: null, card: null, url: null, image: null });
  const grades = gradesFrom([s('2026 DISNEY LORCANA EN 11-WINTERSPELL #227 ANNA ENCHANTED PSA 10'), s('Disney Lorcana Anna Ice Breaker Enchanted PSA 10'),
    s('Disney Lorcana Anna #140 PSA 10'), s('Disney Lorcana #227 Elsa Enchanted PSA 10')], card);
  assert.equal(grades['PSA 10'].count, 2);
});

test('photo tools check what they are sent', async () => {
  fake(200, { detections: [{ confidence: 'High', card: { id: 'x', name: 'A', year: '2024', releaseName: 'Topps', setName: 'Base' } }], detectedCount: 1 });
  const post = (path, body, type, vars = env) => worker.fetch(new Request(`https://w.dev${path}`, { method: 'POST', headers: { Origin: SITE, 'Content-Type': type }, body }), vars, { waitUntil() {} });
  assert.equal((await post('/identify', 'x', 'text/html')).status, 400);
  assert.equal((await (await post('/identify', 'x', 'image/jpeg')).json()).cards[0].card.set, '2024 Topps Base');
  assert.equal((await post('/read', '{"photos":["https://evil.example/x.jpg"]}', 'application/json')).status, 400);
  assert.equal((await post('/read', '{"photos":["data:image/jpeg;base64,AAAA"]}', 'application/json')).status, 503);
  const AI = { run: async () => ({ response: '{"kind":"pokemon","name":"Pikachu","number":"58/102","set":"","year":"1999","serial":"","grader":"","grade":"","cert":""}' }) };
  assert.equal((await (await post('/read', '{"photos":["data:image/jpeg;base64,AAAA"]}', 'application/json', { ...env, AI })).json()).name, 'Pikachu');
  assert.equal((await post('/match', '{"photos":["data:image/jpeg;base64,AAAA"],"ids":["../x"]}', 'application/json', { ...env, AI })).status, 400);
  const pre = await worker.fetch(new Request('https://w.dev/read', { method: 'OPTIONS', headers: { Origin: SITE } }), env, {});
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), SITE);
  assert.equal((await ask('/card?id=not-an-id')).status, 400);
  assert.equal((await ask('/set?id=1&page=0')).status, 400);
});

test('a used-up month is told apart from searching too fast', async () => {
  const answer = (search, count) => { globalThis.fetch = async (url) => (String(url).includes('subscription') ? Response.json(count.body ?? {}, { status: count.status ?? 200 }) : Response.json({}, { status: search })); };
  const get = async () => { const r = await ask('/sales?q=cooper flagg'); return [r.status, (await r.json()).monthly ?? false]; };
  answer(429, { body: { calls: 300 } }); assert.deepEqual(await get(), [429, false]);
  answer(429, { body: { calls: 750 } }); assert.deepEqual(await get(), [429, true]);
  answer(403, { body: { calls: 750 } }); assert.deepEqual(await get(), [429, true]);
  answer(403, { status: 403 }); assert.deepEqual(await get(), [502, false]); // a bad key is not a used-up month
  answer(402, {}); assert.deepEqual(await get(), [429, true]);
  answer(429, { status: 429 }); assert.deepEqual(await get(), [429, true]);
  answer(200, {}); assert.equal(renews(new Date('2026-12-30T10:00:00Z')).toISOString().slice(0, 10), '2027-01-01');
});
