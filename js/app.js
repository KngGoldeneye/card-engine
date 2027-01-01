import { applyFilters, sortCards, bestPrice, queryShard } from './search.js';
import { search, loadGames } from './sources.js';
import { plainQuery, sportsLink } from './ebay.js';
import { atGrade, gradeOrder, loadSets, salesReady } from './sales.js';
import { findSets, searchLink, sportLink } from './sports.js';
import { factsFit, FEATURES, groupVersions } from './facts.js';
import { expandNickname } from './suggest.js';
import { go, liveLink, openCard, soldLink } from './details.js';
import { cardKey, findSaved, isSaved, load, removeKey, save } from './saved.js';
import { MONTHLY, setupLimit } from './limit.js';
import { setupTheme } from './theme.js';
import { setupVoice } from './voice.js';
import { setupSuggestions } from './typing.js';
import { drawCards, setupCards } from './page-cards.js';
import { drawSet, drawSetList, findSet, setupSets } from './page-sets.js';
import { setupScan } from './page-scan.js';
import { $, count, el, picture, say, sticker, usd } from './ui.js';

const POCKETS = 9;
const SPREAD = POCKETS * 2;
const TABS = [['', 'All games'], ['3', 'Pokémon'], ['magic', 'Magic'], ['2', 'Yu-Gi-Oh!'], ['68', 'One Piece'], ['71', 'Lorcana'], ['other', 'Sports']];
const names = new Map();
let cards = [];
let failed = [];
let limited = false;
let monthly = false;
let more = false;
let instead = null;
let game = '';
let page = 0;
let list = [];
let latest = 0;
let slow = 0;
let view = 'search';
let openSet = null;
const features = new Set();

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
  $('where').textContent = `${first + 1} to ${Math.min(first + SPREAD, list.length)} of ${list.length.toLocaleString()}`;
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
    el('span', { className: 'meta', textContent: [card.number && `#${card.number}`, card.rarity, card.grade].filter(Boolean).join(' ') }),
  );
  button.addEventListener('click', () => openCard(card));
  if (card.siblings) {
    const top = Math.max(...card.siblings.map((c) => bestPrice(c) ?? 0));
    button.append(el('span', { className: 'meta versions-tag', textContent: `${card.siblings.length} versions${top > (price ?? 0) ? `, up to ${usd.format(top)}` : ''}` }));
  }
  const heart = el('button', { type: 'button', className: 'heart', attrs: { 'aria-pressed': String(isSaved(card)), 'aria-label': `Save ${card.name}` } });
  heart.addEventListener('click', () => {
    const key = cardKey(card);
    if (findSaved(key).length) { removeKey(key, 'Saved'); if (findSaved(key).length) say('Still in one of your other lists. Open the card to remove it there.'); else say('Removed from Saved.'); } else say(save(card, { list: 'Saved' }) ? 'Saved. Find it under My cards.' : 'Your browser did not keep it.');
    heart.setAttribute('aria-pressed', String(isSaved(card)));
    showSavedCount();
  });
  const li = el('li', {}, button, heart);
  li.card = card;
  return li;
}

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
      found = findSets(await loadSets(), query, sport);
    } catch { /* the buttons above still work */ }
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
  const show = other || (!game && query && (!cards.length || cards.some((c) => c.sales)));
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

const numberOrNull = (input) => (input.value === '' ? null : Number(input.value));

function fillOptions(select, values, all, order) {
  const current = select.value;
  select.replaceChildren(el('option', { value: '', textContent: all }),
    ...[...new Set(values.filter(Boolean))].sort(order).map((v) => el('option', { value: v, textContent: v })));
  select.value = values.includes(current) ? current : '';
}

function render() {
  page = 0;
  const sold = cards.some((c) => c.sales);
  const sport = sold ? $('sport').value : '';
  // Cards show their ungraded price until a grade is chosen.
  const grade = sold ? $('rarity').value : '';
  const wanted = { league: $('league').value, team: $('team').value, player: $('player').value, from: $('from').value, to: $('to').value, features: [...features] };
  const shown = (grade ? cards.map((c) => atGrade(c, grade)).filter(Boolean) : cards).filter((c) => factsFit(c, wanted));
  const single = applyFilters(sport ? shown.filter((c) => c.sport === sport) : shown, {
    min: numberOrNull($('min')), max: numberOrNull($('max')),
    rarity: sold ? '' : $('rarity').value, set: $('set').value, pricedOnly: $('priced').checked,
  });
  list = sortCards($('group').checked ? groupVersions(single) : single, $('sort').value);

  drawSpread();
  fillHolder();

  const query = $('query').value.trim();
  const other = game === 'other';
  const boxes = single.filter((c) => c.sealed).length;
  let message = [single.length - boxes || !boxes ? count(single.length - boxes, 'card', 'cards') : '', boxes ? count(boxes, 'box or pack', 'boxes and packs') : ''].filter(Boolean).join(' and ');
  if (!query) message = `Most valuable right now: ${message}`;
  if (sold && list.length) {
    const unclear = sport ? cards.filter((c) => !c.sport).length : 0;
    message = `${message} from past sales, by CardSight AI`;
    if (unclear) message += `. ${unclear.toLocaleString()} more did not say which sport; choose All sports to see them.`;
  }
  if (!list.length) message = cards.length
    ? 'Nothing fits these filters. Clear a filter to see more.'
    : 'Nothing found. Check the spelling or choose a different game.';
  if (failed.length) message += `${/[.?!]$/.test(message) ? '' : '.'} Could not load ${failed.join(' or ')}.`;
  const sports = drawSports(query, other);
  if (sports && !cards.length) message = monthly ? `${MONTHLY} They start again on the 1st. The links below still work.`
    : limited ? 'Too many sports searches for now. Wait a minute and try again, or use the links below.'
    : failed.length ? `Could not load ${failed.join(' or ')} this time. Try again, or use the links below.`
    : query && salesReady() ? 'No sales found on Card Engine. Try fewer words, or look here:'
      : other ? '' : `No card game has a card called “${query}”. If it is a sports card, look it up here:`;
  if (more && list.length) message += '. Magic shows only its most valuable matches; add a set name to narrow it down.';
  if (query && !queryShard(query)) message = 'Type at least two letters.';
  $('count').textContent = message;
  $('nickname').hidden = !nickname;
  $('nickname').textContent = nickname ? `Showing results for ${nickname}.` : '';
  if (instead) {
    const fix = el('button', { type: 'button', className: 'instead', textContent: instead });
    fix.addEventListener('click', () => { $('query').value = instead; run(); });
    $('count').append(' Did you mean ', fix, '?');
  }
  for (const node of document.querySelectorAll('.game-only')) node.hidden = other && !cards.length;
  $('sport-box').hidden = !other && !sold && $('sports').hidden;
  $('rarity-name').textContent = sold ? 'Grade' : $('kind').value === 'sealed' ? 'Type' : 'Rarity';

  // On phones the filters are folded away, so say how many are in use.
  const used = ['min', 'max', 'rarity', 'set', 'sport', ...FACTS, 'from', 'to'].filter((id) => $(id).value).length + ($('kind').value !== 'all') + $('priced').checked + features.size;
  $('show-filters').textContent = used ? `Filters (${used} on)` : 'Filters';

  $('again').hidden = !failed.length || monthly;
  $('elsewhere').hidden = !query || sports;
  $('live').href = liveLink(`${query} card`);
  $('ebay').href = soldLink(`${query} card`);
  $('pricecharting').href = `https://www.pricecharting.com/search-products?q=${encodeURIComponent(query)}&type=prices`;
}

const FACTS = ['league', 'team', 'player'];
/** Offer only the choices that the cards on the page can answer. */
function fillFacts() {
  const facts = cards.map((c) => c.facts).filter(Boolean);
  for (const [id, all] of [['league', 'Any league'], ['team', 'Any team'], ['player', 'Any player']]) {
    fillOptions($(id), facts.map((f) => f[id]), all);
    $(`${id}-box`).hidden = $(id).options.length < 3 && !$(id).value;
  }
  $('year-box').hidden = !facts.some((f) => f.year);
  if ($('year-box').hidden) { $('from').value = ''; $('to').value = ''; }
  const amount = (name) => facts.filter((f) => f.features.includes(name)).length;
  const offered = FEATURES.filter((name) => amount(name));
  for (const name of [...features]) if (!offered.includes(name)) features.delete(name);
  $('features').hidden = !offered.length;
  $('features').replaceChildren(...offered.map((name) => {
    const b = el('button', { type: 'button', textContent: `${name} (${amount(name).toLocaleString()})`, attrs: { 'aria-pressed': String(features.has(name)) } });
    b.addEventListener('click', () => { if (features.has(name)) features.delete(name); else features.add(name); b.setAttribute('aria-pressed', String(features.has(name))); render(); });
    return b;
  }));
}

let nickname = '';

/** With no search, "all" lists cards: cases of boxes would crowd out the top cards. */
const shownKind = (query) => (query || $('kind').value !== 'all' ? $('kind').value : 'cards');

/** Search again. Each new search gets its own step for the Back button. */
async function run({ step = true } = {}) {
  const ticket = ++latest;
  const typed = $('query').value.trim();
  const query = expandNickname(typed);
  nickname = query !== typed ? query : '';
  if (view !== 'search') showPage('search');
  const params = new URLSearchParams();
  if (typed) params.set('q', typed);
  if ($('kind').value !== 'all') params.set('show', $('kind').value);
  if (game) params.set('game', game);
  const address = params.size ? `?${params}` : location.pathname;
  goTo(step, address);
  document.title = query ? `${query}: card prices on Card Engine` : 'Card Engine: trading card prices';

  markTab();
  $('count').textContent = 'Searching…';
  $('again').hidden = true;
  clearTimeout(slow);
  slow = setTimeout(() => { $('count').textContent = 'Still searching. Popular players can take up to 30 seconds the first time.'; }, 4000);
  let found = await search(query, game, names, shownKind(query));
  // Some games, such as KeyForge, are only sold as boxes and decks.
  if (!query && !found.cards.length && !found.failed.length && game !== 'other' && shownKind(query) === 'cards' && $('kind').value === 'all') {
    found = await search(query, game, names, 'sealed');
  }
  if (ticket !== latest) return; // a newer search has started
  ({ cards, failed, limited, monthly, more, instead } = found);
  clearTimeout(slow);
  const graded = cards.some((c) => c.sales);
  fillOptions($('rarity'), graded ? cards.flatMap((c) => Object.keys(c.grades)) : cards.map((c) => c.rarity),
    graded ? 'Ungraded first' : $('kind').value === 'sealed' ? 'Any type' : 'Any rarity', graded ? gradeOrder : undefined);
  fillOptions($('set'), cards.map((c) => c.set), 'Any set');
  fillFacts();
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

function fillFromAddress(params) {
  $('query').value = params.get('q') ?? '';
  $('kind').value = ['cards', 'sealed'].includes(params.get('show')) ? params.get('show') : 'all';
}

const opened = {};
const TITLES = { search: '', scan: 'Scan a card', cards: 'My cards', sets: 'Sets' };
const goTo = (step, address) => { if (step && address !== (location.search || location.pathname)) history.pushState(null, '', address); };

function showPage(name) {
  view = name;
  for (const page of Object.keys(TITLES)) {
    $(`page-${page}`).hidden = page !== name;
    $(`nav-${page}`).setAttribute('aria-current', page === name ? 'page' : 'false');
  }
  if (name !== 'search') document.title = `${TITLES[name]}: Card Engine`;
}

/** Open one of the other pages, or a set. */
function visit(name, { set = null, title = null, step = true } = {}) {
  $('detail').close();
  showPage(name);
  openSet = set;
  const params = new URLSearchParams({ page: name });
  if (set) params.set('set', set);
  goTo(step, `?${params}`);
  opened[name]?.();
  if (name === 'cards') drawCards();
  if (name === 'sets') { if (set) drawSet(set, title); else drawSetList(); }
  if (step) window.scrollTo({ top: 0 });
}

/** Show the page an address names. Returns false when it is an ordinary search. */
function openPage(params) {
  const name = params.get('page');
  if (!name || name === 'search' || !Object.hasOwn(TITLES, name)) return false;
  const set = params.get('set');
  visit(name, { set: name === 'sets' && /^(cs-[0-9a-f-]{36}|mtg-[a-z0-9]{2,8}|[0-9a-f]{10})$/i.test(set ?? '') ? set : null, step: false });
  return true;
}

function showSavedCount() {
  const n = load().items.reduce((sum, i) => sum + i.quantity, 0);
  $('nav-cards').textContent = n ? `My cards (${n.toLocaleString()})` : 'My cards';
}

function connectPages() {
  go.search = (query, id = '', kind = 'all') => {
    $('detail').close();
    $('query').value = query;
    game = id;
    $('kind').value = kind;
    for (const x of ['min', 'max', 'rarity', 'set', 'sport', ...FACTS, 'from', 'to']) $(x).value = '';
    features.clear();
    run();
    window.scrollTo({ top: 0 });
  };
  go.set = async (set, title, id) => {
    const found = set ?? await findSet(title, id).catch(() => null);
    if (found) visit('sets', { set: found, title }); else go.search(title, String(id ?? ''));
  };
  go.sets = () => visit('sets');
  go.changed = () => {
    showSavedCount();
    if (view === 'search') for (const li of $('spread').querySelectorAll('li')) if (li.card) li.querySelector('.heart')?.setAttribute('aria-pressed', String(isSaved(li.card)));
  };
  for (const name of Object.keys(TITLES)) $(`nav-${name}`).addEventListener('click', () => { if (name === 'search') run(); else visit(name); });
  $('detail').addEventListener('close', () => { if (view === 'cards') drawCards(); else if (view === 'sets' && openSet) drawSet(openSet); });
  showSavedCount();
}

async function start() {
  // Before anything loads, so it can never replace what a visitor types.
  const first = new URLSearchParams(location.search);
  fillFromAddress(first);
  if (/^(magic|other|\d+)$/.test(first.get('game') ?? '')) game = first.get('game');
  setupTheme($('swatches'), $('color'));
  setupVoice($('mic'), $('heard'), heard);
  setupSuggestions($('query'), $('suggestions'), () => run());
  connectPages();
  setupLimit();
  setupCards();
  setupSets(names);
  opened.scan = setupScan(names);
  if (Object.hasOwn(TITLES, first.get('page') ?? '')) showPage(first.get('page'));

  $('search').addEventListener('submit', (e) => { e.preventDefault(); $('heard').textContent = ''; run(); });
  $('kind').addEventListener('change', () => { $('rarity').value = ''; $('set').value = ''; run(); });
  $('game').addEventListener('change', () => chooseGame($('game').value === 'more' ? '' : $('game').value));
  for (const id of ['min', 'max', 'rarity', 'set', 'sort', 'priced', 'grade', 'sport', ...FACTS, 'from', 'to', 'group']) {
    $(id).addEventListener('input', render);
  }
  $('clear').addEventListener('click', () => {
    for (const id of ['min', 'max', 'rarity', 'set', ...FACTS, 'from', 'to']) $(id).value = '';
    features.clear();
    fillFacts();
    $('priced').checked = false;
    $('grade').value = '';
    $('sport').value = '';
    $('sort').value = 'high';
    if ($('kind').value === 'all') { render(); return; }
    $('kind').value = 'all';
    run();
  });
  $('again').addEventListener('click', () => run());
  $('prev').addEventListener('click', () => turnPage(-1));
  $('next').addEventListener('click', () => turnPage(1));
  setupHolder();
  $('show-filters').addEventListener('click', (e) => {
    e.currentTarget.setAttribute('aria-expanded', String(e.currentTarget.getAttribute('aria-expanded') !== 'true'));
  });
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
  names.set(1, 'Magic');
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

  const fromAddress = () => {
    const params = new URLSearchParams(location.search);
    if (openPage(params)) return;
    fillFromAddress(params);
    game = options.some(([v]) => v === params.get('game')) ? params.get('game') : '';
    run({ step: false });
  };
  window.addEventListener('popstate', () => { $('detail').close(); fromAddress(); });
  // Someone may have searched while the games were loading: keep what they typed.
  if (!options.some(([v]) => v === game)) game = '';
  if (view === 'search') run({ step: false });
  else openPage(new URLSearchParams(location.search));
}

start();
