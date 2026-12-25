import test from 'node:test';
import assert from 'node:assert/strict';
import { distance, nearlyMatches, rowMatches, searchShards, searchWords, suggest } from '../js/search.js';

const zard = ['Charizard', 3, 'Base Set', '004/102', 'Holo Rare', [['Unlimited Holofoil', 500]], 1];

test('a search can use the set, number, rarity and game', () => {
  for (const q of ['charizard', 'charizard base set', 'base set charizard', 'pokemon charizard', 'charizard 4/102', 'Charizard 004/102', 'charizard card', 'charizard holo'])
    assert.ok(rowMatches(zard, q, 'Pokémon'), q);
  for (const q of ['charizard 5/102', 'charizard jungle', 'blastoise']) assert.ok(!rowMatches(zard, q, 'Pokémon'), q);
});

test('index files are chosen from the words that matter', () => {
  assert.deepEqual(searchShards('pokemon charizard', new Set(['pokemon'])), ['ch']);
  assert.deepEqual(searchShards('charizard 4/102'), ['ch']);
  assert.deepEqual(searchShards('pokemon', new Set(['pokemon'])), ['po']);
  assert.deepEqual(searchWords('crush card virus'), ['crush', 'virus']);
  assert.deepEqual(searchWords('card'), ['card']);
});

test('misspellings are corrected or forgiven', () => {
  assert.equal(distance('charzard', 'charizard'), 1);
  assert.equal(distance('pikahcu', 'pikachu'), 1);
  assert.equal(suggest('charzard ex', ['Charizard ex', 'Charmander']), 'charizard ex');
  assert.equal(suggest('charizard', ['Charizard']), null);
  assert.equal(suggest('pikachu gogh', ['Pikachu', 'Gogo Dodo']), null);
  assert.equal(suggest('zzzzqq', ['Zapdos']), null);
  assert.ok(nearlyMatches('2024 Macklin Celebrini RC', 'maclin celebrinni'));
  assert.ok(!nearlyMatches('2024 Connor Bedard', 'macklin celebrini'));
});
