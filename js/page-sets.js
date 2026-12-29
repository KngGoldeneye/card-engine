// "Sets": browse any set, tick off the cards you have and see what is missing.
import { loadSet, loadSetList } from './sources.js';
import { bestPrice, words } from './search.js';
import { checklist, trouble } from './helper.js';
import { cardKey, COLLECTION, findSaved, followSet, load, removeKey, save, unfollowSet } from './saved.js';
import { versionName } from './facts.js';
import { go, openCard } from './details.js';
import { $, count, drawInSteps, el, picture, say, sticker, usd } from './ui.js';

let all = null;
let names = new Map();
let ticket = 0;
let filter = 'all';
const total = (n) => Math.max(1, n);

const have = (card) => findSaved(cardKey(card), COLLECTION).length > 0;
/** Versions share a number, so a set is counted by its numbers, like the pages of a sticker book. */
const slot = (card) => String(card.number || card.name);

async function sets() {
  all ??= loadSetList(names);
  all.catch(() => { all = null; });
  return all;
}

const bar = (owned, of) => el('div', { className: 'progress', attrs: { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': of, 'aria-valuenow': owned, 'aria-label': 'Cards you have' } }, el('i', { attrs: { style: `--share: ${(owned / total(of)) * 100}%` } }));

export async function drawSetList() {
  const mine = ++ticket;
  $('set-view').hidden = true;
  $('set-list').hidden = false;
  const following = load().sets;
  $('my-sets').replaceChildren(...(following.length ? [el('h2', { textContent: 'Sets you are filling' }), el('ul', { className: 'set-rows' }, ...following.map((s) => el('li', {}, el('button', { type: 'button', on: { click: () => go.set(s.id, s.name) } },
    el('strong', { textContent: s.name }), el('span', { textContent: `${s.game}, ${(s.owned ?? 0).toLocaleString()} of ${s.total.toLocaleString()}` }), bar(s.owned ?? 0, s.total)))))] : []));
  let list;
  try { list = await sets(); } catch { $('set-count').textContent = 'The sets could not be loaded. Try again in a moment.'; return; }
  if (mine !== ticket) return;
  const typed = words($('set-query').value);
  const game = $('set-game').value;
  const games = [...new Map(list.map((s) => [String(s.game), s.gameName]))].sort((a, b) => a[1].localeCompare(b[1]));
  if ($('set-game').options.length < 2) $('set-game').append(...games.map(([value, textContent]) => el('option', { value, textContent })));
  const found = list.filter((s) => (!game || String(s.game) === game) && typed.every((w) => words(`${s.name} ${s.gameName}`).some((h) => h.startsWith(w))));
  $('set-count').textContent = `${count(found.length, 'set', 'sets')}. Sports sets open from a card: press “Set checklist”.`;
  $('set-results').replaceChildren(...drawInSteps(found, (s) => el('li', {}, el('button', { type: 'button', on: { click: () => go.set(s.id, s.name) } }, el('strong', { textContent: s.name }), el('span', { textContent: `${s.gameName}, ${count(s.total, 'card', 'cards')}` }))), 80));
  $('set-results').firstChild.className = 'set-rows';
}

/** Find a set's id from its name, for links on a card. */
export async function findSet(name, game) {
  return (await sets()).find((s) => s.name === name && (game === undefined || s.game === game))?.id ?? null;
}

export async function drawSet(id, title) {
  const mine = ++ticket;
  $('set-list').hidden = true;
  $('set-view').hidden = false;
  const head = $('set-head');
  const body = $('set-cards');
  const sports = id.startsWith('cs-');
  head.replaceChildren(el('h1', { textContent: title ?? 'Set' }), el('p', { className: 'working', textContent: 'Loading the set…' }));
  body.replaceChildren();
  let cards = [];
  let size = 0;
  let page = 0;
  let gameName = 'Sports';
  try {
    if (sports) {
      const first = await checklist(id.slice(3));
      size = first.total;
      cards = first.cards.map(fromRecord);
    } else {
      const info = (await sets()).find((s) => s.id === id);
      title = info?.name ?? title;
      gameName = info?.gameName ?? '';
      cards = await loadSet(id, names);
      size = new Set(cards.map(slot)).size;
    }
  } catch (error) {
    if (mine === ticket) head.replaceChildren(el('h1', { textContent: title ?? 'Set' }), el('p', { textContent: sports ? trouble(error) : 'This set could not be loaded. Try again in a moment.' }));
    return;
  }
  if (mine !== ticket) return;
  if (!cards.length) { head.replaceChildren(el('h1', { textContent: title ?? 'Set' }), el('p', { textContent: 'No cards are listed for this set.' })); return; }
  title ??= cards[0].set;

  const status = el('p', { attrs: { role: 'status' } });
  const track = el('div');
  const follow = el('button', { type: 'button', className: 'plain-button' });
  const isFollowed = () => load().sets.find((s) => s.id === id);
  const update = () => {
    const slots = new Map();
    for (const c of cards) slots.set(slot(c), (slots.get(slot(c)) ?? false) || have(c));
    const owned = [...slots.values()].filter(Boolean).length;
    // The cheapest version is enough to fill a gap.
    const missing = new Map();
    for (const c of cards) if (!slots.get(slot(c)) && bestPrice(c) !== null) { const low = Math.min(...c.prices.map((p) => p[1])); missing.set(slot(c), Math.min(missing.get(slot(c)) ?? Infinity, low)); }
    const cost = [...missing.values()].reduce((a, b) => a + b, 0);
    status.replaceChildren(el('strong', { textContent: `${owned.toLocaleString()} of ${size.toLocaleString()}` }), ` (${Math.floor((owned / total(size)) * 100)}%). `, owned >= size ? 'Complete!' : cost ? `The missing cards cost about ${usd.format(cost)}.` : '');
    track.replaceChildren(bar(owned, size));
    const saved = isFollowed();
    if (saved) { saved.owned = owned; saved.total = size; }
    follow.textContent = saved ? 'Stop tracking this set' : 'Track this set';
  };
  follow.addEventListener('click', () => { if (isFollowed()) unfollowSet(id); else followSet({ id, name: title, game: gameName, total: size, owned: 0 }); update(); say(isFollowed() ? 'You are tracking this set. Find it under Sets.' : 'Stopped tracking.'); });
  const choose = el('div', { className: 'row', attrs: { role: 'group', 'aria-label': 'Which cards to show' } }, ...[['all', 'All cards'], ['missing', 'Missing'], ['have', 'Have']].map(([value, textContent]) => el('button', { type: 'button', className: 'plain-button', textContent, attrs: { 'aria-pressed': String(filter === value) }, on: { click: (e) => {
    filter = value;
    for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
    show();
  } } })));
  head.replaceChildren(el('button', { type: 'button', className: 'plain-button', textContent: 'All sets', on: { click: () => go.sets() } }), el('h1', { textContent: title }), el('p', { textContent: `${gameName}${sports ? '. Checklist by CardSight AI' : ''}` }), status, track, el('div', { className: 'row' }, choose, follow));

  const tile = (card) => {
    const box = el('input', { type: 'checkbox', checked: have(card) });
    box.addEventListener('change', () => {
      if (box.checked) { save(card, { list: COLLECTION, version: versionName(card) }); if (!isFollowed()) followSet({ id, name: title, game: gameName, total: size, owned: 0 }); } else removeKey(cardKey(card), COLLECTION);
      li.classList.toggle('have', box.checked);
      update();
      go.changed();
    });
    const li = el('li', { className: box.checked ? 'have' : '' }, el('button', { type: 'button', className: 'pocket', on: { click: () => (sports ? go.search(card.wanted, 'other') : openCard(card)) } }, el('span', { className: 'sleeve' }, picture(card, card.image)), sports ? null : sticker(bestPrice(card)), el('strong', { textContent: card.name }),
      el('span', { className: 'meta', textContent: [card.number && `#${card.number}`, card.rarity].filter(Boolean).join(' ') })), el('label', { className: 'have-it' }, box, ' I have it'));
    return li;
  };
  function show() {
    const list = cards.filter((c) => filter === 'all' || have(c) === (filter === 'have'));
    const more = sports && cards.length < size ? el('button', { type: 'button', className: 'plain-button', textContent: `Load more of the checklist (${cards.length} of ${size})` }) : null;
    more?.addEventListener('click', async () => {
      more.disabled = true;
      try { const next = await checklist(id.slice(3), page + 1); page += 1; cards.push(...next.cards.map(fromRecord)); update(); show(); } catch (error) { more.disabled = false; say(trouble(error)); }
    });
    body.replaceChildren(...(list.length ? drawInSteps(list, tile) : [el('p', { textContent: filter === 'have' ? 'You have not ticked any cards here yet.' : 'Nothing is missing from the cards shown.' })]), ...(more ? [more] : []));
  }
  update();
  show();
}

const fromRecord = (r) => ({ game: 'other', gameName: 'Sports', name: r.name, set: r.set, number: r.number, rarity: r.features.filter((f) => !/-/.test(f)).join(' '), cardId: r.id, setId: r.setId, parallel: '', prices: [], image: null, large: null, wanted: `${r.name} ${r.set.replace(/ Base Set$/, '')} ${r.number}`.trim() });

export function setupSets(gameNames) {
  names = gameNames;
  let wait = 0;
  $('set-query').addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(drawSetList, 150); });
  $('set-game').addEventListener('change', drawSetList);
  $('set-form').addEventListener('submit', (e) => { e.preventDefault(); drawSetList(); });
}
