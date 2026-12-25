import { applyFilters, sortCards, bestPrice, queryShard } from './search.js';
import { search, loadGames } from './sources.js';
import { ebayReady, liveListings, listingQuery, relevant, summarize, total, plainQuery, sportsLink } from './ebay.js';
import { findSets, searchLink, sportLink } from './sports.js';
import { drawGraph, inRange, loadHistory, longDate, priceOn } from './history.js';
import { setupTheme } from './theme.js';
import { setupVoice } from './voice.js';

const $ = (id) => document.getElementById(id);
const POCKETS = 9;
const SPREAD = POCKETS * 2;
const TABS = [['', 'All games'], ['3', 'Pokémon'], ['magic', 'Magic'], ['2', 'Yu-Gi-Oh!'], ['68', 'One Piece'], ['71', 'Lorcana'], ['other', 'Sports']];
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const names = new Map();
let cards = [];
let failed = [];
let game = '';
let page = 0;
let list = [];
let latest = 0;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

const picture = (card, src) => {
  const frame = el('span', { className: 'art' }, el('span', { className: 'art-name', textContent: card.name }));
  if (src) {
    const img = el('img', { src, alt: '', loading: 'lazy', decoding: 'async' });
    img.addEventListener('error', () => img.remove());
    frame.append(img);
  }
  return frame;
};

const sticker = (price) => el('span', {
  className: price === null ? 'sticker none' : 'sticker',
  textContent: price === null ? 'No price' : usd.format(price),
});

const emptyPocket = () => {
  const li = el('li', { className: 'empty' }, el('span', { className: 'sleeve' }, el('span', { className: 'art' })));
  li.setAttribute('aria-hidden', 'true');
  return li;
};

function sheet(cardsOnPage) {
  const empties = Array.from({ length: POCKETS - cardsOnPage.length }, emptyPocket);
  return el('ul', { className: cardsOnPage.length ? 'sheet' : 'sheet blank' }, ...cardsOnPage.map(pocket), ...empties);
}

/** Lay out the current two pages; direction animates a page turn. */
function drawSpread(direction = '') {
  const first = page * SPREAD;
  const rings = el('span', { className: 'rings' }, el('i'), el('i'), el('i'));
  const spread = $('spread');
  spread.className = `spread ${direction}`;
  spread.replaceChildren(
    sheet(list.slice(first, first + POCKETS)), sheet(list.slice(first + POCKETS, first + SPREAD)), rings);
  spread.hidden = !list.length;
  const last = Math.max(0, Math.ceil(list.length / SPREAD) - 1);
  $('turn').hidden = last === 0;
  $('prev').disabled = page === 0;
  $('next').disabled = page === last;
  $('where').textContent = `Cards ${first + 1} to ${Math.min(first + SPREAD, list.length)} of ${list.length.toLocaleString()}`;
}

function turnPage(step) {
  page += step;
  drawSpread(step > 0 ? 'next' : 'back');
  document.querySelector('.tabs').scrollIntoView({ block: 'start' });
}

/** Put the first card that has a picture into the holder beside the search. */
function fillHolder() {
  const holder = $('holder');
  const card = list.find((c) => c.image && bestPrice(c) !== null && !c.noImage);
  holder.hidden = !card;
  if (!card || holder.card === card) return;
  holder.card = card;
  const art = picture(card, card.large);
  art.querySelector('img').addEventListener('error', () => { card.noImage = true; if (holder.card === card) fillHolder(); });
  holder.replaceChildren(el('span', { className: 'shell' }, art), sticker(bestPrice(card)));
  holder.setAttribute('aria-label', `${card.name}, ${usd.format(bestPrice(card))}. See prices`);
}

function setupHolder() {
  const holder = $('holder');
  holder.addEventListener('click', () => openCard(holder.card));
  holder.addEventListener('pointermove', (e) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const box = holder.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width;
    const y = (e.clientY - box.top) / box.height;
    holder.style.setProperty('--ry', `${(x - 0.5) * 28}deg`);
    holder.style.setProperty('--rx', `${(0.5 - y) * 20}deg`);
    holder.style.setProperty('--foil', `${x * 100}%`);
  });
  holder.addEventListener('pointerleave', () => {
    holder.style.setProperty('--ry', '0deg');
    holder.style.setProperty('--rx', '0deg');
  });
}

function chooseGame(id) {
  game = id;
  $('rarity').value = '';
  $('set').value = '';
  run();
}

function markTab() {
  let found = false;
  for (const b of $('tabs').children) {
    const on = b.dataset.game === game;
    found ||= on;
    b.className = on ? 'on' : '';
    b.setAttribute('aria-pressed', String(on));
  }
  $('game').className = found ? '' : 'on';
  $('game').value = found ? 'more' : game;
}

function pocket(card) {
  const price = bestPrice(card);
  const button = el('button', { type: 'button', className: 'pocket' },
    el('span', { className: 'sleeve' }, picture(card, card.image)),
    sticker(price),
    el('strong', { textContent: card.name }),
    el('span', { className: 'meta', textContent: [card.gameName, card.set].filter(Boolean).join(', ') }),
    el('span', { className: 'meta', textContent: [card.number && `#${card.number}`, card.rarity].filter(Boolean).join(' ') }),
  );
  button.addEventListener('click', () => openCard(card));
  return el('li', {}, button);
}

/** Fill the details window with what eBay sellers are asking right now. */
async function showLive(card, box) {
  box.replaceChildren(el('h3', { textContent: 'On eBay right now' }), el('p', { textContent: 'Checking eBay…' }));
  let found;
  try {
    found = await liveListings(listingQuery(card), 'game');
  } catch {
    box.lastChild.textContent = 'Could not reach eBay. Close this card and open it again to retry.';
    return;
  }
  const items = relevant(found.items, card);
  if (!items.length) {
    box.lastChild.textContent = 'No matching listings on eBay right now.';
    return;
  }
  const groups = [['Ungraded', items.filter((i) => !i.graded)], ['Graded', items.filter((i) => i.graded)]];
  const rows = groups.map(([label, group]) => [label, summarize(group)]).filter(([, s]) => s).map(([label, s]) =>
    el('tr', {}, el('th', { scope: 'row', textContent: `${label} (${s.count})` }), el('td', { textContent: usd.format(s.low) }), el('td', { textContent: usd.format(s.middle) })));
  const cheapest = [...items].sort((a, b) => total(a) - total(b)).slice(0, 5).map((i) => el('li', {},
    el('a', { href: i.url, target: '_blank', rel: 'noopener', textContent: i.title }),
    el('span', { textContent: `${usd.format(i.price)}${i.shipping === null ? ', shipping not shown' : i.shipping ? ` + ${usd.format(i.shipping)} shipping` : ', free shipping'}` })));
  box.replaceChildren(
    el('h3', { textContent: 'On eBay right now' }),
    el('table', {},
      el('thead', {}, el('tr', {}, el('th', { scope: 'col', textContent: 'Listings' }), el('th', { scope: 'col', textContent: 'Lowest' }), el('th', { scope: 'col', textContent: 'Typical' }))),
      el('tbody', {}, ...rows)),
    el('ul', { className: 'listings' }, ...cheapest),
    el('p', { className: 'note', textContent: `Buy It Now asking prices at ${new Date(found.asOf).toLocaleTimeString(undefined, { timeStyle: 'short' })}, not sale prices.` }),
  );
}

/** Price graph with a finish menu, time ranges and a date lookup. */
async function showHistory(card, box) {
  const heading = el('h3', { textContent: 'Price history' });
  const note = el('p', { textContent: 'Loading past prices…' });
  box.replaceChildren(heading, note);
  let all;
  try {
    all = await loadHistory(card.productId);
  } catch {
    note.textContent = 'Could not load past prices. Close this card and open it again to retry.';
    return;
  }
  const finishes = Object.keys(all);
  if (!finishes.length) { note.textContent = 'No past prices are recorded for this card.'; return; }

  const finish = el('select', {}, ...finishes.map((f) => el('option', { value: f, textContent: f })));
  // Start with the finish whose price is on the card's sticker.
  finish.value = [...card.prices].sort((a, b) => b[1] - a[1]).map(([f]) => f).find((f) => all[f]) ?? finishes[0];
  const range = el('select', {}, ...[['0', 'All'], ['12', 'Last year'], ['3', 'Last 3 months']].map(([value, textContent]) => el('option', { value, textContent })));
  const date = el('input', { type: 'date' });
  const readout = el('p', { className: 'readout' });
  readout.setAttribute('aria-live', 'polite');
  const plot = el('div', { className: 'plot' });
  const say = (p, extra = '') => readout.replaceChildren(el('strong', { textContent: usd.format(p.price) }), ` on ${longDate(p.date)}${extra}`);

  const draw = () => {
    const points = inRange(all[finish.value], Number(range.value));
    const [first, last] = [points[0], points.at(-1)];
    date.min = all[finish.value][0].date;
    date.max = all[finish.value].at(-1).date;
    date.value = '';
    const change = last.price - first.price;
    say(last, points.length < 2 ? '' : change === 0 ? `, the same as ${longDate(first.date)}`
      : `, ${change > 0 ? 'up' : 'down'} ${usd.format(Math.abs(change))} (${Math.round((Math.abs(change) / first.price) * 100)}%) since ${longDate(first.date)}`);
    plot.replaceChildren(drawGraph(points, Math.max(280, plot.clientWidth), (p) => { date.value = p.date; say(p); }));
  };
  const lookUp = () => {
    if (!date.value) return;
    const p = priceOn(all[finish.value], date.value);
    if (!p) { readout.textContent = `No price is recorded before ${longDate(all[finish.value][0].date)}.`; return; }
    if (!inRange(all[finish.value], Number(range.value)).includes(p)) {
      const day = date.value;
      range.value = '0';
      draw();
      date.value = day;
    }
    plot.firstChild.show(p);
    say(p, p.date === date.value ? '' : `, the last price recorded before ${longDate(date.value)}`);
  };
  finish.addEventListener('change', draw);
  range.addEventListener('change', draw);
  date.addEventListener('change', lookUp);
  box.replaceChildren(heading,
    el('div', { className: 'history-options' },
      finishes.length > 1 ? el('label', {}, 'Finish ', finish) : null,
      el('label', {}, 'Show ', range), el('label', {}, 'Price on date ', date)),
    readout, plot,
    el('p', { className: 'note', textContent: 'TCGplayer market prices: monthly since February 2024, and weekly for the last 3 months.' }));
  draw();
}

function openCard(card) {
  const history = card.productId ? el('section', { className: 'history' }) : null;
  const live = card.source !== 'eBay' && ebayReady() ? el('section', { className: 'live' }) : null;
  const shipping = card.shipping == null ? null
    : el('p', { textContent: card.shipping ? `Shipping: ${usd.format(card.shipping)}` : 'Free shipping' });
  const rows = card.prices.map(([finish, value]) =>
    el('tr', {}, el('th', { scope: 'row', textContent: finish }), el('td', { textContent: usd.format(value) })));
  $('detail-body').replaceChildren(
    picture(card, card.large),
    el('div', {},
      el('h2', { textContent: card.name }),
      el('p', { textContent: [card.gameName, card.set].filter(Boolean).join(', ') }),
      el('p', { textContent: [card.number && `#${card.number}`, card.rarity].filter(Boolean).join(' ') }),
      rows.length ? el('table', {}, el('tbody', {}, ...rows)) : el('p', { textContent: 'No market price yet.' }),
      shipping,
      live,
      el('p', {}, el('a', { href: card.url, target: '_blank', rel: 'noopener', textContent: `View on ${card.source}` })),
      el('p', {}, el('a', { href: liveLink(`${card.name} ${card.set} ${card.number ?? ''}`), target: '_blank', rel: 'noopener', textContent: 'See live eBay listings' })),
      el('p', {}, el('a', { href: soldLink(`${card.name} ${card.set} ${card.number ?? ''}`), target: '_blank', rel: 'noopener', textContent: 'See sold prices on eBay' })),
    ),
    ...(history ? [history] : []),
  );
  $('detail').showModal();
  if (history) showHistory(card, history);
  if (live) showLive(card, live);
}

const liveLink = (q) => `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(plainQuery(q))}`;

let sportSets = null;
let setsShown = 0;
let setsFor = '';

/** List the sports sets that fit the search, each linked to its price page. */
async function drawSets(query, sport, more = false) {
  const key = `${query}|${sport}`;
  if (key === setsFor && !more) return;
  setsShown = key === setsFor ? setsShown + 24 : 24;
  setsFor = key;
  let found = [];
  if (query || sport) {
    try {
      sportSets ??= await (await fetch('sports-sets.json')).json();
      found = findSets(sportSets, query, sport);
    } catch { sportSets = null; }
  }
  if (key !== setsFor) return; // a newer search has started
  $('sets-title').hidden = !found.length;
  $('sets-title').textContent = found[0]?.player ? `Look in one set (${found.length.toLocaleString()})` : `Matching sets (${found.length.toLocaleString()})`;
  $('sets').replaceChildren(...found.slice(0, setsShown).map((s) => el('li', {},
    el('a', { href: s.url, target: '_blank', rel: 'noopener' },
      el('strong', { textContent: s.name }),
      el('span', { textContent: s.player ? `${s.sport}, find ${s.player}` : s.sport })))));
  $('more-sets').hidden = found.length <= setsShown;
}

/** The sports price finder: on the Sports tab, or when no game has the card. */
function drawSports(query, other) {
  const show = (other && !list.length) || (!game && query && !cards.length && !failed.length);
  $('sports').hidden = !show;
  if (!show) return false;
  const sport = $('sport').value;
  const sportName = sport && $('sport').selectedOptions[0].textContent;
  const ready = Boolean(query || sport);
  $('sports-title').textContent = query ? `“${query}” ${sportName ? sportName.replace(/^[A-Z](?=[a-z])/, (l) => l.toLowerCase()) : 'sports'} card prices`
    : sport ? `${sportName} card prices` : 'Look up a sports card';
  $('sports-help').textContent = query
    ? 'Prices open in a new tab. Add a year or set, such as “1986 Fleer”, to find the right card faster.'
    : 'Type a player, year or set in the search bar above, such as “Michael Jordan 1986 Fleer”, or pick a sport.';
  $('sports-links').hidden = !ready;
  $('grade-box').hidden = !ready;
  const options = { query, sport, grade: $('grade').value, min: $('min').value, max: $('max').value, sort: $('sort').value };
  $('sports-sold').href = sportsLink({ ...options, sold: true });
  $('sports-live').href = sportsLink({ ...options, sold: false });
  $('sports-guide').href = query ? searchLink(plainQuery(query)) : sportLink(sport);
  drawSets(query, sport);
  return true;
}

const soldLink = (q) => `${liveLink(q)}&LH_Sold=1&LH_Complete=1`;

const numberOrNull = (input) => (input.value === '' ? null : Number(input.value));

function fillOptions(select, values, all) {
  const current = select.value;
  select.replaceChildren(el('option', { value: '', textContent: all }),
    ...[...new Set(values.filter(Boolean))].sort().map((v) => el('option', { value: v, textContent: v })));
  select.value = values.includes(current) ? current : '';
}

function render() {
  page = 0;
  list = sortCards(applyFilters(cards, {
    min: numberOrNull($('min')), max: numberOrNull($('max')),
    rarity: $('rarity').value, set: $('set').value, pricedOnly: $('priced').checked,
  }), $('sort').value);

  drawSpread();
  fillHolder();

  const query = $('query').value.trim();
  const other = game === 'other';
  let message = `${list.length.toLocaleString()} ${list.length === 1 ? 'card' : 'cards'}`;
  if (!query) message = `Most valuable right now: ${message}`;
  if (other && ebayReady() && query && list.length) message = `${message} for sale on eBay right now. These are asking prices, not sale prices.`;
  else if (other && ebayReady() && query && !failed.length) message = cards.length
    ? 'No listings fit these filters. Clear a filter to see more.'
    : 'No listings on eBay right now. Try fewer words.';
  else if (other) message = query && !ebayReady()
    ? 'Sports and non-game cards have no free price feed. Use the sold listings below.'
    : query ? '' : 'Type a player, year and set to look up prices.';
  else if (!list.length) message = cards.length
    ? 'No cards fit these filters. Clear a filter to see more.'
    : 'No cards found. Check the spelling or choose a different game.';
  if (query && !queryShard(query)) message = 'Type at least two letters.';
  if (failed.length) message += ` Could not load ${failed.join(' or ')}. Search again in a minute.`;
  const sports = drawSports(query, other);
  if (sports) message = failed.length ? `Could not load ${failed.join(' or ')}. The links below still work.`
    : other ? '' : `No card game has a card called “${query}”. If it is a sports card, look it up here:`;
  $('count').textContent = message;
  for (const node of document.querySelectorAll('.game-only')) node.hidden = other && !ebayReady();

  $('elsewhere').hidden = !query || sports;
  $('live').href = liveLink(`${query} card`);
  $('ebay').href = soldLink(`${query} card`);
  $('pricecharting').href = `https://www.pricecharting.com/search-products?q=${encodeURIComponent(query)}&type=prices`;
}

async function run() {
  const ticket = ++latest;
  const query = $('query').value.trim();
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if (game) params.set('game', game);
  history.replaceState(null, '', params.size ? `?${params}` : location.pathname);

  markTab();
  $('count').textContent = 'Searching…';
  const found = await search(query, game, names);
  if (ticket !== latest) return; // a newer search has started
  ({ cards, failed } = found);
  fillOptions($('rarity'), cards.map((c) => c.rarity), 'Any rarity');
  fillOptions($('set'), cards.map((c) => c.set), 'Any set');
  render();
}

function heard({ query, game: spokenGame, min, max, sort, sport }) {
  $('sport').value = sport ?? '';
  $('query').value = query;
  if (spokenGame !== null && (spokenGame === 'other' || spokenGame === 'magic' || names.has(Number(spokenGame)))) game = spokenGame;
  $('min').value = min ?? '';
  $('max').value = max ?? '';
  if (sort) $('sort').value = sort;
  $('rarity').value = '';
  $('set').value = '';
  run();
}

async function start() {
  setupTheme($('swatches'), $('color'));
  setupVoice($('mic'), $('heard'), heard);

  $('search').addEventListener('submit', (e) => { e.preventDefault(); $('heard').textContent = ''; run(); });
  $('game').addEventListener('change', () => chooseGame($('game').value === 'more' ? '' : $('game').value));
  for (const id of ['min', 'max', 'rarity', 'set', 'sort', 'priced', 'grade', 'sport']) {
    $(id).addEventListener('input', render);
  }
  $('clear').addEventListener('click', () => {
    for (const id of ['min', 'max', 'rarity', 'set']) $(id).value = '';
    $('priced').checked = false;
    $('grade').value = '';
    $('sport').value = '';
    $('sort').value = 'high';
    render();
  });
  $('prev').addEventListener('click', () => turnPage(-1));
  $('next').addEventListener('click', () => turnPage(1));
  setupHolder();
  $('more-sets').addEventListener('click', () => drawSets($('query').value.trim(), $('sport').value, true));
  $('close').addEventListener('click', () => $('detail').close());
  $('detail').addEventListener('click', (e) => { if (e.target === $('detail')) $('detail').close(); });

  let games = [];
  try {
    const data = await loadGames();
    games = data?.games ?? [];
    if (data?.updated) $('updated').textContent = `Last price update: ${new Date(data.updated).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.`;
  } catch { /* the search reports the failure */ }
  const tabNames = new Map(TABS);
  for (const [id, name] of games) names.set(id, tabNames.get(String(id)) ?? name);
  const options = [['', 'All games'], ['magic', 'Magic: The Gathering'],
    ...games.map(([id, name]) => [String(id), name]), ['other', 'Sports and other cards']];
  const more = options.filter(([id]) => !tabNames.has(id));
  $('game').replaceChildren(...[['more', 'More games'], ...more].map(([value, textContent]) => el('option', { value, textContent })));

  $('tabs').replaceChildren(...TABS.filter(([id]) => options.some(([v]) => v === id)).map(([id, textContent]) => {
    const b = el('button', { type: 'button', textContent });
    b.dataset.game = id;
    b.addEventListener('click', () => chooseGame(id));
    return b;
  }));

  const params = new URLSearchParams(location.search);
  $('query').value = params.get('q') ?? '';
  if (options.some(([v]) => v === params.get('game'))) game = params.get('game');
  run();
}

start();
