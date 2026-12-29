import { applyFilters, sortCards, bestPrice, queryShard } from './search.js';
import { search, loadGames } from './sources.js';
import { plainQuery, sportsLink } from './ebay.js';
import { atGrade, findGrades, forSale, gradeOrder, loadSets, olderSales, salesReady } from './sales.js';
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
let limited = false;
let more = false;
let instead = null;
let game = '';
let page = 0;
let list = [];
let latest = 0;
let slow = 0;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

const picture = (card, src) => {
  const frame = el('span', { className: card.sealed ? 'art whole' : 'art' }, el('span', { className: 'art-name', textContent: card.name }));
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
  return el('li', {}, button);
}

/** Price graph with a finish menu, time ranges and a date lookup. */
async function showHistory(card, box) {
  const heading = el('h3', { textContent: 'Price history' });
  const note = el('p', { textContent: 'Loading past prices…' });
  box.replaceChildren(heading, note);
  let all;
  try {
    all = card.history ?? await loadHistory(card.productId);
  } catch {
    note.textContent = 'Could not load past prices. Close this card and open it again to retry.';
    return;
  }
  const finishes = Object.keys(all).filter((f) => all[f].length);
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
  let older = null;
  if (card.found && !card.searched) {
    older = el('button', { type: 'button', className: 'older', textContent: 'Find older sales' });
    older.addEventListener('click', async () => {
      older.disabled = true;
      older.textContent = 'Searching…';
      const before = card.count;
      try {
        await olderSales(card);
        card.searched = true;
      } catch {
        older.disabled = false;
        older.textContent = 'Could not load older sales. Try again';
        return;
      }
      await showHistory(card, box);
      if (card.count === before) box.append(el('p', { className: 'note', textContent: 'No older sales were found.' }));
    });
  }
  box.replaceChildren(heading,
    el('div', { className: 'history-options' },
      finishes.length > 1 ? el('label', {}, 'Finish ', finish) : null,
      el('label', {}, 'Show ', range), el('label', {}, 'Price on date ', date)),
    readout, plot,
    el('p', { className: 'note', textContent: card.history ? `Finished auction sales found for this card: ${card.count.toLocaleString()}.`
      : 'TCGplayer market prices: monthly since February 2024, and weekly for the last 3 months.' }),
    ...(older ? [older] : []));
  draw();
}

/** What the card costs on eBay today. Loaded on request, to save the monthly searches. */
function showForSale(card, box) {
  const button = el('button', { type: 'button', className: 'older', textContent: 'Show eBay prices right now' });
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = 'Checking eBay…';
    let found;
    try {
      found = await forSale(card);
    } catch (error) {
      button.disabled = false;
      button.textContent = error.limited ? 'Too many searches. Try again in a minute' : 'Could not reach eBay. Try again';
      return;
    }
    const { buy, groups, auctions, asOf } = found;
    const line = (l, text) => el('li', {},
      el(l.url ? 'a' : 'span', l.url ? { href: l.url, target: '_blank', rel: 'noopener', textContent: l.title } : { textContent: l.title }),
      el('span', { textContent: text }));
    box.replaceChildren(el('h3', { textContent: 'On eBay right now' }), ...(buy.length || auctions.length ? [
      ...(groups.length ? [el('table', {},
        el('thead', {}, el('tr', {}, ...['Buy It Now', 'Lowest', 'Typical'].map((t) => el('th', { scope: 'col', textContent: t })))),
        el('tbody', {}, ...groups.map((g) => el('tr', {}, el('th', { scope: 'row', textContent: `${g.label} (${g.count})` }),
          el('td', { textContent: usd.format(g.low) }), el('td', { textContent: usd.format(g.middle) })))))] : []),
      el('ul', { className: 'listings' },
        ...buy.slice(0, 5).map((l) => line(l, `${usd.format(l.price)}, Buy It Now`)),
        ...auctions.slice(0, 3).map((l) => line(l, `${usd.format(l.price)} bid so far${l.date ? `, ends ${longDate(l.date)}` : ''}`))),
      el('p', { className: 'note', textContent: `Checked ${new Date(asOf).toLocaleTimeString(undefined, { timeStyle: 'short' })}, by CardSight AI. These are asking prices before shipping, not sale prices.` }),
    ] : [el('p', { textContent: 'No matching listings found. The eBay links above may show more.' })]));
  });
  box.replaceChildren(button);
}

/**
 * Buttons that switch the open card between ungraded and graded. Sports sales
 * already hold their grades; for game cards they are looked up on request.
 */
function gradeBar(card, base) {
  if (base.sealed) return null;
  const bar = el('div', { className: 'grades' });
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Grade');
  const views = new Map(Object.keys(base.grades ?? {}).map((g) => [g, atGrade(base, g)]));
  if (!base.sales) views.set('Ungraded', base);
  const current = card.grade ?? 'Ungraded';
  const order = [...views.keys()].sort(gradeOrder);
  const extra = [];
  for (const [i, grade] of order.entries()) {
    const price = bestPrice(views.get(grade));
    const b = el('button', { type: 'button' }, el('span', { textContent: grade }), el('strong', { textContent: price === null ? 'No price' : usd.format(price) }),
      views.get(grade).count === 1 ? el('small', { textContent: '1 sale' }) : null);
    b.setAttribute('aria-pressed', String(grade === current));
    if (i >= 8 && order.length > 9 && order.indexOf(current) < 8) { b.hidden = true; extra.push(b); }
    b.addEventListener('click', () => {
      openCard(views.get(grade), base);
      $('detail-body').querySelector('.grades [aria-pressed="true"]')?.focus();
    });
    bar.append(b);
  }
  if (extra.length) {
    const all = el('button', { type: 'button', className: 'find', textContent: `More grades (${extra.length})` });
    all.addEventListener('click', () => { for (const b of extra) b.hidden = false; all.remove(); extra[0].focus(); });
    bar.append(all);
  }
  if (!base.sales && !base.grades && salesReady()) {
    const find = el('button', { type: 'button', className: 'find', textContent: 'Find graded prices' });
    find.addEventListener('click', async () => {
      find.disabled = true;
      find.textContent = 'Searching graded sales…';
      try {
        await findGrades(base);
      } catch (error) {
        find.disabled = false;
        find.textContent = error.limited ? 'Too many searches. Try again in a minute' : 'Could not load graded sales. Try again';
        return;
      }
      if (!$('detail').open || !find.isConnected) { // closed, or another card was opened meanwhile
        find.disabled = false;
        return;
      }
      openCard(card, base);
    });
    bar.append(find);
  }
  if (!base.sales && base.grades && !Object.keys(base.grades).length) bar.append(el('p', { textContent: 'No graded sales found for this card.' }));
  return bar;
}

function openCard(card, base = card) {
  const ebayWords = `${card.name} ${card.set} ${card.number ?? ''} ${card.grade && card.grade !== 'Ungraded' && !card.sealed ? card.grade : ''}`;
  const market = salesReady() ? el('section', { className: 'market' }) : null;
  const history = card.productId || card.history ? el('section', { className: 'history' }) : null;
  const sales = card.sales?.length ? el('ul', { className: 'listings' }, ...card.sales.map((s) => el('li', {},
    el(s.url ? 'a' : 'span', s.url ? { href: s.url, target: '_blank', rel: 'noopener', textContent: s.title } : { textContent: s.title }),
    el('span', { textContent: `${usd.format(s.price)}${s.date ? ` on ${longDate(s.date)}` : ''}` })))) : null;
  const rows = card.prices.map(([finish, value]) =>
    el('tr', {}, el('th', { scope: 'row', textContent: finish }), el('td', { textContent: usd.format(value) })));
  $('detail-body').replaceChildren(
    picture(card, card.large),
    el('div', {},
      el('h2', { textContent: card.name }),
      el('p', { textContent: [card.gameName, card.set].filter(Boolean).join(', ') }),
      el('p', { textContent: [card.number && `#${card.number}`, card.rarity].filter(Boolean).join(' ') }),
      gradeBar(card, base),
      rows.length ? el('table', {}, el('tbody', {}, ...rows)) : el('p', { textContent: 'No market price yet.' }),
      ...(sales ? [el('h3', { textContent: 'Latest sales' }), sales] : []),
      card.url && el('p', {}, el('a', { href: card.url, target: '_blank', rel: 'noopener', textContent: `View on ${card.source}` })),
      el('p', {}, el('a', { href: liveLink(ebayWords), target: '_blank', rel: 'noopener', textContent: 'See live eBay listings' })),
      el('p', {}, el('a', { href: soldLink(ebayWords), target: '_blank', rel: 'noopener', textContent: 'See sold prices on eBay' })),
    ),
    ...(market ? [market] : []),
    ...(history ? [history] : []),
  );
  if (!$('detail').open) $('detail').showModal();
  if (market) showForSale(card, market);
  if (history) showHistory(card, history);
}

const liveLink = (q) => `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(plainQuery(q))}`;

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

const soldLink = (q) => `${liveLink(q)}&LH_Sold=1&LH_Complete=1`;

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
  const shown = grade ? cards.map((c) => atGrade(c, grade)).filter(Boolean) : cards;
  list = sortCards(applyFilters(sport ? shown.filter((c) => c.sport === sport) : shown, {
    min: numberOrNull($('min')), max: numberOrNull($('max')),
    rarity: sold ? '' : $('rarity').value, set: $('set').value, pricedOnly: $('priced').checked,
  }), $('sort').value);

  drawSpread();
  fillHolder();

  const query = $('query').value.trim();
  const other = game === 'other';
  const boxes = list.filter((c) => c.sealed).length;
  const count = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
  let message = [list.length - boxes || !boxes ? count(list.length - boxes, 'card', 'cards') : '', boxes ? count(boxes, 'box or pack', 'boxes and packs') : ''].filter(Boolean).join(' and ');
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
  if (sports && !cards.length) message = limited ? 'Too many sports searches for now. Wait a minute and try again. If it keeps happening, this month’s free searches are used up; the links below still work.'
    : failed.length ? `Could not load ${failed.join(' or ')} this time. Try again, or use the links below.`
    : query && salesReady() ? 'No sales found on Card Engine. Try fewer words, or look here:'
      : other ? '' : `No card game has a card called “${query}”. If it is a sports card, look it up here:`;
  if (more && list.length) message += '. Magic shows only its most valuable matches; add a set name to narrow it down.';
  if (query && !queryShard(query)) message = 'Type at least two letters.';
  $('count').textContent = message;
  if (instead) {
    const fix = el('button', { type: 'button', className: 'instead', textContent: instead });
    fix.addEventListener('click', () => { $('query').value = instead; run(); });
    $('count').append(' Did you mean ', fix, '?');
  }
  for (const node of document.querySelectorAll('.game-only')) node.hidden = other && !cards.length;
  $('sport-box').hidden = !other && !sold && $('sports').hidden;
  $('rarity-name').textContent = sold ? 'Grade' : $('kind').value === 'sealed' ? 'Type' : 'Rarity';

  // On phones the filters are folded away, so say how many are in use.
  const used = ['min', 'max', 'rarity', 'set', 'sport'].filter((id) => $(id).value).length + ($('kind').value !== 'all') + $('priced').checked;
  $('show-filters').textContent = used ? `Filters (${used} on)` : 'Filters';

  $('again').hidden = !failed.length;
  $('elsewhere').hidden = !query || sports;
  $('live').href = liveLink(`${query} card`);
  $('ebay').href = soldLink(`${query} card`);
  $('pricecharting').href = `https://www.pricecharting.com/search-products?q=${encodeURIComponent(query)}&type=prices`;
}

/** With no search, "all" lists cards: cases of boxes would crowd out the top cards. */
const shownKind = (query) => (query || $('kind').value !== 'all' ? $('kind').value : 'cards');

/** Search again. Each new search gets its own step for the Back button. */
async function run({ step = true } = {}) {
  const ticket = ++latest;
  const query = $('query').value.trim();
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if ($('kind').value !== 'all') params.set('show', $('kind').value);
  if (game) params.set('game', game);
  const address = params.size ? `?${params}` : location.pathname;
  if (step && address !== (location.search || location.pathname)) history.pushState(null, '', address);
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
  ({ cards, failed, limited, more, instead } = found);
  clearTimeout(slow);
  const graded = cards.some((c) => c.sales);
  fillOptions($('rarity'), graded ? cards.flatMap((c) => Object.keys(c.grades)) : cards.map((c) => c.rarity),
    graded ? 'Ungraded first' : $('kind').value === 'sealed' ? 'Any type' : 'Any rarity', graded ? gradeOrder : undefined);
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

function fillFromAddress(params) {
  $('query').value = params.get('q') ?? '';
  $('kind').value = ['cards', 'sealed'].includes(params.get('show')) ? params.get('show') : 'all';
}

async function start() {
  // Before anything loads, so it can never replace what a visitor types.
  const first = new URLSearchParams(location.search);
  fillFromAddress(first);
  if (/^(magic|other|\d+)$/.test(first.get('game') ?? '')) game = first.get('game');
  setupTheme($('swatches'), $('color'));
  setupVoice($('mic'), $('heard'), heard);

  $('search').addEventListener('submit', (e) => { e.preventDefault(); $('heard').textContent = ''; run(); });
  $('kind').addEventListener('change', () => { $('rarity').value = ''; $('set').value = ''; run(); });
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
    fillFromAddress(params);
    game = options.some(([v]) => v === params.get('game')) ? params.get('game') : '';
    run({ step: false });
  };
  window.addEventListener('popstate', () => { $('detail').close(); fromAddress(); });
  // Someone may have searched while the games were loading: keep what they typed.
  if (!options.some(([v]) => v === game)) game = '';
  run({ step: false });
}

start();
