import test from 'node:test';
import assert from 'node:assert/strict';
import { isSealedSale, rowType, sealedKey, sealedType } from '../js/sealed.js';
import { cardsFromSales, sortListings } from '../js/sales.js';

test('sealed products get a type and accessories do not', () => {
  const types = { 'Pitch Black Booster Box': 'Booster box', 'Pitch Black Booster Box Case': 'Case', 'Pitch Black Booster Pack': 'Pack', 'Chaos Rising Elite Trainer Box': 'Elite trainer box',
    'Charizard ex Premium Collection': 'Collection', 'Commander Deck: Undead': 'Deck', 'Pikachu Card Sleeves': '', 'Ultra Pro Deck Box': '', 'Collector Tin': 'Tin' };
  for (const [name, type] of Object.entries(types)) assert.equal(sealedType(name), type, name);
});

test('sports boxes are kept apart from cards, and breaks are dropped', () => {
  assert.ok(isSealedSale('2025 Topps Chrome Basketball Hobby Box'));
  assert.ok(!isSealedSale('Cooper Flagg 2025 Topps Chrome PSA 10'));
  assert.equal(sealedKey('2025-26 Topps Chrome Hobby Box FACTORY SEALED'), sealedKey('Topps Chrome 2025 Hobby Box - New'));
  const sale = (title, price) => ({ title, price, date: '2026-12-01', grade: null, card: null, url: null, image: null });
  const found = cardsFromSales([sale('2025 Topps Chrome Hobby Box Sealed', 500), sale('Topps Chrome 2025 Hobby Box', 520), sale('2025 Topps Chrome Hobby Box Case Break', 9), sale('2025 Topps Chrome #1', 3)], 'topps chrome');
  assert.deepEqual(found.map((c) => [c.sealed, c.count]), [[true, 2], [false, 1]]);
});

test('eBay listings for a box are boxes, not cases', () => {
  const box = { name: 'Pitch Black Booster Box', gameName: 'Pokémon', sealed: true };
  const l = (title, price) => ({ title, price, grade: null, auction: false, date: null, url: 'https://e' });
  assert.deepEqual(sortListings([l('Pokemon Pitch Black Booster Box Sealed', 150), l('Pitch Black Booster Box Case', 900), l('Pitch Black Booster Pack', 5)], box).buy.map((x) => x.price), [150]);
});

test('boxes with a rarity are sealed, cards named after packs are not', () => {
  assert.equal(rowType('Chromatic Ascension Booster Box', undefined, 'None'), 'Booster box');
  assert.equal(rowType('Chromatic Ascension Booster Pack', '', 'Common'), 'Pack');
  assert.equal(rowType('Hidden Legends Prerelease Kit', '', 'Rare'), 'Collection');
  for (const [name, number, rarity] of [['Lightning Energy (Prize Pack Series 1)', '', 'Common'], ['Bruin (Box Topper)', '', 'Unique'], ['Leader of the Pack', '', 'R'],
    ['Code Card - Booster Pack', '', 'Code Card'], ['Booster Pack Pikachu', '12/100', 'None'], ['Alabaster Box', '', 'Elite']]) assert.equal(rowType(name, number, rarity), '', name);
});
