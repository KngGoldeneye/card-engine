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
  assert.equal(link({ sport: 'hockey' }).get('Sport'), 'Ice Hockey');
  assert.equal(link({ sport: '' }).get('Sport'), null);
  assert.equal(link({ sport: 'mma', grade: 'PSA 10' }).get('_nkw'), 'Macklin Celebrini PSA 10 (UFC,MMA)');
});
