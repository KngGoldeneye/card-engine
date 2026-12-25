import test from 'node:test';
import assert from 'node:assert/strict';
import { historyDates, inRange, priceOn, ticks, toPoints } from '../js/history.js';
import { findSets, setsFromSitemap } from '../js/sports.js';

test('history keeps months, recent weeks and the latest day', () => {
  const dates = historyDates('2026-12-23');
  assert.equal(dates[0], '2024-02-08');
  assert.equal(dates.at(-1), '2026-12-23');
  assert.ok(dates.includes('2024-03-01') && dates.includes('2026-12-01') && dates.includes('2026-12-20'));
  // The next day only one new day is needed.
  assert.deepEqual(historyDates('2026-12-24').filter((d) => !dates.includes(d)), ['2026-12-24']);
});

test('a date finds the last price recorded by then', () => {
  const points = toPoints(['2024-02-08', '2025-06-01', '2026-12-01'], [5, 0, 9]);
  assert.equal(priceOn(points, '2025-07-01').price, 5);
  assert.equal(priceOn(points, '2024-01-01'), null);
  assert.deepEqual(inRange(points, 3).map((p) => p.price), [9]);
});

test('axis covers the prices', () => {
  for (const [low, high] of [[5, 5], [0.02, 0.31], [900, 39500]]) {
    const t = ticks(low, high);
    assert.ok(t[0] <= low && t.at(-1) >= high && t.length > 1 && t.length < 7, `${t}`);
  }
});

test('sports sets match by set words and keep the player', () => {
  const page = (s) => `<loc>https://www.sportscardspro.com/console/${s}</loc>`;
  const sets = setsFromSitemap(['basketball-cards-2025-topps-chrome', 'basketball-cards-2025-topps-chrome?rookies-only=true', 'hockey-cards-2024-upper-deck', 'pokemon-base'].map(page).join(''));
  assert.deepEqual(sets.basketball, ['2025-topps-chrome']);
  const [hit] = findSets(sets, 'Cooper Flagg 2025 Topps', '');
  assert.equal(hit.player, 'cooper flagg');
  assert.match(hit.url, /q=cooper%20flagg%202025%20topps%20chrome/);
  assert.equal(findSets(sets, '2024 upper deck', '')[0].url, 'https://www.sportscardspro.com/console/hockey-cards-2024-upper-deck');
  assert.equal(findSets(sets, 'macklin celebrini', '').length, 0);
  assert.equal(findSets(sets, 'macklin celebrini', 'hockey').length, 0);
  assert.equal(findSets(sets, 'macklin celebrini 2024', 'hockey').length, 1);
  assert.equal(findSets(sets, 'cooper flagg 1999', '').length, 0);
  assert.equal(findSets(sets, '', 'hockey').length, 1);
});
