import test from 'node:test';
import assert from 'node:assert/strict';
import { shardKeys, queryShard, matches, applyFilters, sortCards, bestPrice } from '../js/search.js';
import { plainQuery, sportsLink } from '../js/ebay.js';
import { parseSpeech } from '../js/voice.js';
import { inkFor } from '../js/theme.js';

const card = (name, price, extra = {}) => ({ name, prices: price ? [['Normal', price]] : [], ...extra });

test('index keys cover each word of a name', () => {
  assert.deepEqual(shardKeys('Blue-Eyes White Dragon'), ['bl', 'ey', 'wh', 'dr']);
  assert.equal(queryShard('the dragon'), 'dr');
  assert.equal(queryShard('a'), null);
});

test('matching ignores accents and apostrophes', () => {
  assert.ok(matches("Blaine's Charizard", 'blaines char'));
  assert.ok(matches('Pokémon Center', 'pokemon'));
  assert.ok(!matches('Charizard', 'blastoise'));
});

test('price filters drop unpriced cards, sorting puts them last', () => {
  const cards = [card('A', 5), card('B', null), card('C', 50)];
  assert.deepEqual(applyFilters(cards, { max: 10 }).map((c) => c.name), ['A']);
  assert.deepEqual(sortCards(cards, 'low').map((c) => c.name), ['A', 'C', 'B']);
  assert.deepEqual(sortCards(cards, 'high').map((c) => c.name), ['C', 'A', 'B']);
  assert.equal(bestPrice(cards[1]), null);
});

test('spoken searches become filters', () => {
  assert.deepEqual(parseSpeech('Show me Charizard under 50 dollars.'), { query: 'charizard', game: null, min: null, max: 50, sort: null, sport: null });
  assert.equal(parseSpeech('how much is Black Lotus').query, 'black lotus');
  assert.equal(parseSpeech('find Luffy in One Piece').game, '68');
  assert.equal(parseSpeech('most expensive Pokemon cards').game, '3');
  assert.equal(parseSpeech('most expensive Pokemon cards').query, '');
});

test('card names containing a game word are left alone', () => {
  assert.equal(parseSpeech('dark magician').query, 'dark magician');
  assert.equal(parseSpeech('dark magician').game, null);
});

test('text colour follows the background', () => {
  assert.equal(inkFor('#16161a'), '#ffffff');
  assert.equal(inkFor('#f4f5f7'), '#000000');
});

test('brackets do not reach eBay', () => {
  assert.equal(plainQuery('Cooper Flagg (Ultraviolet)'), 'Cooper Flagg Ultraviolet');
  assert.equal(plainQuery('Macklin Celebrini, "Young Guns"'), 'Macklin Celebrini Young Guns');
});

test('sports can be spoken and filtered', () => {
  const said = parseSpeech('show me Macklin Celebrini hockey cards');
  assert.deepEqual([said.query, said.game, said.sport], ['macklin celebrini', 'other', 'hockey']);
  const link = (o) => new URL(sportsLink({ query: 'Macklin Celebrini', sort: 'high', sold: true, ...o })).searchParams;
  assert.equal(link({ sport: 'hockey', grade: 'PSA 10' }).get('_nkw'), 'Macklin Celebrini PSA 10');
  assert.equal(link({ query: '', sport: 'hockey' }).get('_nkw'), 'hockey');
});

test('everyday spoken sentences are understood', () => {
  const said = (s, want) => { const got = parseSpeech(s); for (const [k, v] of Object.entries(want)) assert.equal(got[k], v, `${s}: ${k}`); };
  said('charizard under $1,000', { query: 'charizard', max: 1000 });
  said('charizard less than twenty five dollars', { query: 'charizard', max: 25 });
  said('charizard under a hundred dollars', { query: 'charizard', max: 100 });
  said('black lotus over two thousand five hundred', { query: 'black lotus', min: 2500 });
  said('pikachu between five and twenty dollars', { query: 'pikachu', min: 5, max: 20 });
  said('pikachu between a hundred and two hundred dollars', { query: 'pikachu', min: 100, max: 200 });
  said('umbreon over one hundred and fifty dollars', { query: 'umbreon', min: 150 });
  said('how much does a black lotus cost', { query: 'black lotus' });
  said('how much is my charizard worth', { query: 'charizard' });
  said('I want to see Pikachu cards', { query: 'pikachu' });
  said('Magic Johnson', { query: 'magic johnson', game: null });
  said('Magic the Gathering Sol Ring', { query: 'sol ring', game: 'magic' });
  said('One Piece Luffy', { query: 'luffy', game: '68' });
});
