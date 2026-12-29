// "My cards": the visitor's lists, what they are worth, and backups.
import { loadHistory } from './history.js';
import { addFacts } from './facts.js';
import { backup, canDrop, change, dropList, getPhoto, load, remove, restore } from './saved.js';
import { go, openCard } from './details.js';
import { $, count, drawInSteps, el, picture, say, sticker, usd } from './ui.js';

let showing = '';
let ticket = 0;

/** Today's price of a saved game card, from the site's own price files. */
async function priceOf(item) {
  if (!item.productId) return null;
  const past = await loadHistory(item.productId).catch(() => ({}));
  const finish = past[item.finish] ? item.finish : Object.keys(past)[0];
  return { all: past, price: past[finish]?.at(-1)?.price ?? null };
}

function reopen(item, found) {
  if (item.game === 'other' || !item.productId) { go.search(item.find || `${item.name} ${item.set}`, item.game === 'magic' ? 'magic' : item.game === 'other' ? 'other' : ''); return; }
  const magic = item.game === 'magic';
  const card = {
    name: item.name, set: item.set, number: item.number, rarity: '', game: magic ? 'magic' : Number(item.game), gameName: item.gameName, productId: item.productId, sealed: item.sealed,
    prices: Object.entries(found?.all ?? {}).map(([f, points]) => [f, points.at(-1).price]), image: item.image, source: 'TCGplayer', url: `https://www.tcgplayer.com/product/${item.productId}`,
    large: magic ? item.image : `https://tcgplayer-cdn.tcgplayer.com/product/${item.productId}_in_1000x1000.jpg`,
  };
  openCard(addFacts([card])[0]);
}

export async function drawCards() {
  const mine = ++ticket;
  const { lists, items } = load();
  if (showing && !lists.includes(showing)) showing = '';
  const chosen = showing ? items.filter((i) => i.list === showing) : items;
  const amount = (l) => items.filter((i) => !l || i.list === l).reduce((n, i) => n + i.quantity, 0);
  $('list-tabs').replaceChildren(...['', ...lists].map((l) => el('button', { type: 'button', className: l === showing ? 'on' : '', textContent: `${l || 'All my cards'} (${amount(l).toLocaleString()})`, attrs: { 'aria-pressed': String(l === showing) }, on: { click: () => { showing = l; drawCards(); } } })));
  $('drop-list').hidden = !showing || !canDrop(showing);
  $('cards-empty').hidden = chosen.length > 0;
  $('cards-empty').textContent = items.length ? 'Nothing in this list yet.' : 'You have not saved any cards yet. Press the heart on a card, or open one and press Save.';
  if (!chosen.length) { $('cards-list').replaceChildren(); $('cards-worth').textContent = ''; return; }

  const prices = new Map();
  const tile = (item) => {
    const price = el('span', { className: 'price-slot' });
    const art = picture(item, item.image);
    getPhoto(item.key, 'front').then((p) => { if (p) { const img = el('img', { src: URL.createObjectURL(p), alt: '' }); art.append(img); } }).catch(() => {});
    const fill = () => {
      const found = prices.get(item);
      price.replaceChildren(item.grade ? el('span', { className: 'meta', textContent: 'Graded: open for prices' }) : item.game === 'other' ? el('span', { className: 'meta', textContent: 'Open to see sold prices' }) : sticker(found?.price ?? null));
    };
    price.fill = fill;
    if (prices.has(item) || item.game === 'other' || item.grade) fill();
    item.slot = price;
    const move = el('select', { attrs: { 'aria-label': `Move ${item.name} to another list` } }, ...load().lists.map((l) => el('option', { value: l, textContent: l })));
    move.value = item.list;
    move.addEventListener('change', () => { change(item, { list: move.value }); say(`Moved to ${move.value}.`); drawCards(); go.changed(); });
    return el('li', {}, el('button', { type: 'button', className: 'pocket', on: { click: () => reopen(item, prices.get(item)) } }, el('span', { className: 'sleeve' }, art), price, el('strong', { textContent: item.name }),
      el('span', { className: 'meta', textContent: `${item.gameName}${item.set ? `, ${item.set}` : ''}` }),
      el('span', { className: 'meta', textContent: [item.number && `#${item.number}`, item.version && !/^(regular|base)$/i.test(item.version) ? item.version : '', item.grade, item.quantity > 1 ? `${item.quantity} copies` : ''].filter(Boolean).join(', ') })),
    el('div', { className: 'tile-tools' }, move, el('button', { type: 'button', className: 'plain-button', textContent: 'Remove', attrs: { 'aria-label': `Remove ${item.name}` }, on: { click: () => { remove(item); say(`Removed ${item.name}.`); drawCards(); go.changed(); } } })));
  };
  $('cards-list').replaceChildren(...drawInSteps(chosen, tile));
  $('cards-worth').textContent = 'Adding up today’s prices…';
  const priced = chosen.filter((i) => i.productId && !i.grade);
  const queue = [...priced];
  await Promise.all(Array.from({ length: 6 }, async () => { for (let i; (i = queue.shift());) { prices.set(i, await priceOf(i)); if (mine !== ticket) return; i.slot?.fill?.(); } }));
  if (mine !== ticket) return;
  const total = priced.reduce((sum, i) => sum + (prices.get(i)?.price ?? 0) * i.quantity, 0);
  const left = chosen.length - priced.filter((i) => prices.get(i)?.price).length;
  $('cards-worth').replaceChildren(el('strong', { textContent: usd.format(total) }), ` in today’s market prices${left ? `, not counting ${count(left, 'card', 'cards')} that are graded, from sports, or without a price` : ''}.`);
}

export function setupCards() {
  $('drop-list').addEventListener('click', () => {
    const name = showing;
    if (!confirm(`Delete the list “${name}”? Its cards move to Saved.`)) return;
    dropList(name);
    showing = '';
    say(`Deleted ${name}.`);
    drawCards();
  });
  $('backup').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([backup()], { type: 'application/json' }));
    el('a', { href: url, download: `card-engine-${new Date().toISOString().slice(0, 10)}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    say('Backup downloaded. It does not include your photos.');
  });
  $('restore').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const added = file.size < 20e6 ? restore(await file.text()) : null;
    say(added === null ? 'That file is not a Card Engine backup.' : added ? `Added ${count(added, 'card', 'cards')} from the backup.` : 'You already have every card in that backup.');
    drawCards();
    go.changed();
  });
}
