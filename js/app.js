import { applyFilters, sortCards, bestPrice, queryShard } from './search.js';
import { search, loadGames } from './sources.js';
import { setupTheme } from './theme.js';
import { setupVoice } from './voice.js';

const $ = (id) => document.getElementById(id);
const PAGE = 36;
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const names = new Map();
let cards = [];
let failed = [];
let shown = PAGE;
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

function pocket(card) {
  const price = bestPrice(card);
  const button = el('button', { type: 'button', className: 'pocket' },
    picture(card, card.image),
    el('span', { className: price === null ? 'sticker none' : 'sticker', textContent: price === null ? 'No price' : usd.format(price) }),
    el('strong', { textContent: card.name }),
    el('span', { className: 'meta', textContent: `${card.gameName}, ${card.set}` }),
    el('span', { className: 'meta', textContent: [card.number && `#${card.number}`, card.rarity].filter(Boolean).join(' ') }),
  );
  button.addEventListener('click', () => openCard(card));
  return el('li', {}, button);
}

function openCard(card) {
  const rows = card.prices.map(([finish, value]) =>
    el('tr', {}, el('th', { scope: 'row', textContent: finish }), el('td', { textContent: usd.format(value) })));
  $('detail-body').replaceChildren(
    picture(card, card.large),
    el('div', {},
      el('h2', { textContent: card.name }),
      el('p', { textContent: `${card.gameName}, ${card.set}` }),
      el('p', { textContent: [card.number && `#${card.number}`, card.rarity].filter(Boolean).join(' ') }),
      rows.length ? el('table', {}, el('tbody', {}, ...rows)) : el('p', { textContent: 'No market price yet.' }),
      el('p', {}, el('a', { href: card.url, target: '_blank', rel: 'noopener', textContent: `View on ${card.source}` })),
      el('p', {}, el('a', { href: soldLink(`${card.name} ${card.set} ${card.number ?? ''}`), target: '_blank', rel: 'noopener', textContent: 'See sold prices on eBay' })),
    ),
  );
  $('detail').showModal();
}

const soldLink = (q) => `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q.trim())}&LH_Sold=1&LH_Complete=1`;

const numberOrNull = (input) => (input.value === '' ? null : Number(input.value));

function fillOptions(select, values, all) {
  const current = select.value;
  select.replaceChildren(el('option', { value: '', textContent: all }),
    ...[...new Set(values.filter(Boolean))].sort().map((v) => el('option', { value: v, textContent: v })));
  select.value = values.includes(current) ? current : '';
}

function render() {
  const list = sortCards(applyFilters(cards, {
    min: numberOrNull($('min')), max: numberOrNull($('max')),
    rarity: $('rarity').value, set: $('set').value, pricedOnly: $('priced').checked,
  }), $('sort').value);

  $('results').replaceChildren(...list.slice(0, shown).map(pocket));
  $('more').hidden = list.length <= shown;

  const query = $('query').value.trim();
  const other = $('game').value === 'other';
  let message = `${list.length.toLocaleString()} ${list.length === 1 ? 'card' : 'cards'}`;
  if (!query) message = `Most valuable right now: ${message}`;
  if (other) message = query
    ? 'Sports and non-game cards have no free price feed. Use the sold listings below.'
    : 'Type a player, year and set to look up sold prices.';
  else if (!list.length) message = cards.length
    ? 'No cards fit these filters. Clear a filter to see more.'
    : 'No cards found. Check the spelling or choose a different game.';
  if (query && !queryShard(query)) message = 'Type at least two letters.';
  if (failed.length) message += ` Could not load ${failed.join(' or ')}. Search again in a minute.`;
  $('count').textContent = message;

  $('elsewhere').hidden = !query;
  $('ebay').href = soldLink(`${query} card`);
  $('pricecharting').href = `https://www.pricecharting.com/search-products?q=${encodeURIComponent(query)}&type=prices`;
}

async function run() {
  const ticket = ++latest;
  const query = $('query').value.trim();
  const game = $('game').value;
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if (game) params.set('game', game);
  history.replaceState(null, '', params.size ? `?${params}` : location.pathname);

  $('count').textContent = 'Searching…';
  const found = await search(query, game, names);
  if (ticket !== latest) return; // a newer search has started
  ({ cards, failed } = found);
  shown = PAGE;
  fillOptions($('rarity'), cards.map((c) => c.rarity), 'Any rarity');
  fillOptions($('set'), cards.map((c) => c.set), 'Any set');
  render();
}

function heard({ query, game, min, max, sort }) {
  $('query').value = query;
  if (game !== null && [...$('game').options].some((o) => o.value === game)) $('game').value = game;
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
  $('game').addEventListener('change', () => { $('rarity').value = ''; $('set').value = ''; run(); });
  for (const id of ['min', 'max', 'rarity', 'set', 'sort', 'priced']) {
    $(id).addEventListener('input', () => { shown = PAGE; render(); });
  }
  $('clear').addEventListener('click', () => {
    for (const id of ['min', 'max', 'rarity', 'set']) $(id).value = '';
    $('priced').checked = false;
    $('sort').value = 'high';
    render();
  });
  $('more').addEventListener('click', () => { shown += PAGE; render(); });
  $('close').addEventListener('click', () => $('detail').close());
  $('detail').addEventListener('click', (e) => { if (e.target === $('detail')) $('detail').close(); });

  let games = [];
  try {
    const data = await loadGames();
    games = data?.games ?? [];
    if (data?.updated) $('updated').textContent = `Snapshot prices updated ${new Date(data.updated).toLocaleDateString()}.`;
  } catch { /* the search reports the failure */ }
  for (const [id, name] of games) names.set(id, name);
  const options = [['', 'All games'], ['magic', 'Magic: The Gathering'],
    ...games.map(([id, name]) => [String(id), name]), ['other', 'Sports and other cards']];
  $('game').replaceChildren(...options.map(([value, textContent]) => el('option', { value, textContent })));

  const params = new URLSearchParams(location.search);
  $('query').value = params.get('q') ?? '';
  if (options.some(([v]) => v === params.get('game'))) $('game').value = params.get('game');
  run();
}

start();
