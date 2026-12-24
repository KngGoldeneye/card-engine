// Current eBay listings: what sellers are asking right now.
import { EBAY_API } from './config.js';
import { words } from './search.js';

/** eBay reads brackets, quotes and commas as search commands, so drop them. */
export const plainQuery = (s) => s.replace(/[()[\]{}"“”,*]/g, ' ').replace(/\s+/g, ' ').trim();

// How eBay's own Sport filter names each sport.
const EBAY_SPORT = {
  basketball: 'Basketball', baseball: 'Baseball', football: 'Football', hockey: 'Ice Hockey', soccer: 'Soccer',
  wrestling: 'Wrestling', boxing: 'Boxing', golf: 'Golf', tennis: 'Tennis', racing: 'Auto Racing',
};

/** eBay search for sports cards that honours the sport, price filters and sort order. */
export function sportsLink({ query, sport, grade, min, max, sort, sold }) {
  const words = [plainQuery(query), grade, sport === 'mma' ? '(UFC,MMA)' : ''].filter(Boolean).join(' ');
  const params = new URLSearchParams({ _nkw: words, _sacat: '261328' });
  if (EBAY_SPORT[sport]) { params.set('_dcat', '261328'); params.set('Sport', EBAY_SPORT[sport]); }
  if (min) params.set('_udlo', min);
  if (max) params.set('_udhi', max);
  if (sold) { params.set('LH_Sold', '1'); params.set('LH_Complete', '1'); }
  // Newest sales are the best guide to value, so sold prices keep date order.
  else if (sort !== 'name') params.set('_sop', sort === 'low' ? '15' : '16');
  return `https://www.ebay.com/sch/i.html?${params}`;
}

export const ebayReady = (api = EBAY_API) => Boolean(api);

const JUNK = /\b(proxy|custom|replica|reprint|digital|lot of|bundle|you pick|choose your|pick your|empty|sticker|code card)\b/i;

/** "Charizard - 4/102 (Holo)" becomes "Charizard 4/102 Pokémon". */
export function listingQuery(card) {
  const name = card.name.replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\s-\s+[\w/-]*\d[\w/-]*\s*$/, ' ');
  const parts = [name, card.number || card.set, card.gameName];
  return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}

/** Keep listings that look like this exact card. */
export function relevant(items, card) {
  const name = words(card.name.replace(/[([][^)\]]*[)\]]/g, ' ').split(' - ')[0]);
  const number = (card.number ?? '').split('/')[0].toLowerCase().replace(/^0+(?=\d)/, '');
  return items.filter((item) => {
    if (JUNK.test(item.title)) return false;
    const title = words(item.title).map((w) => w.replace(/^0+(?=\d)/, ''));
    const tokens = words(number).map((w) => w.replace(/^0+(?=\d)/, ''));
    return name.every((w) => title.includes(w.replace(/^0+(?=\d)/, ''))) && tokens.every((t) => title.includes(t));
  });
}

export const total = (item) => item.price + (item.shipping ?? 0);

/** Lowest and middle asking price, shipping included when known. */
export function summarize(items) {
  const totals = items.map(total).sort((a, b) => a - b);
  if (!totals.length) return null;
  const mid = totals.length >> 1;
  return {
    count: totals.length,
    low: totals[0],
    middle: totals.length % 2 ? totals[mid] : (totals[mid - 1] + totals[mid]) / 2,
  };
}

const safe = (address, host) => {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && (url.hostname === host || url.hostname.endsWith(`.${host}`));
  } catch { return false; }
};

export async function liveListings(query, kind) {
  const res = await fetch(`${EBAY_API}/search?${new URLSearchParams({ q: plainQuery(query).slice(0, 100), kind })}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`eBay helper answered ${res.status}`);
  const { items, asOf } = await res.json();
  return {
    asOf,
    items: items.filter((i) => safe(i.url, 'ebay.com')).map((i) => ({ ...i, image: safe(i.image, 'ebayimg.com') ? i.image : null })),
  };
}

/** Sports results: each listing fills a pocket in the binder. */
export async function sportsCards(query) {
  if (words(query).join('').length < 2) return [];
  const { items } = await liveListings(query, 'sports');
  return items.filter((i) => !JUNK.test(i.title)).map((i) => ({
    name: i.title, set: /graded/i.test(i.condition) ? '' : i.condition, number: '',
    rarity: i.graded ? 'Graded' : 'Ungraded',
    prices: [['Asking price', i.price]],
    game: 'other', gameName: 'eBay listing',
    image: i.image, large: i.image?.replace(/s-l\d+\./, 's-l500.'),
    url: i.url, source: 'eBay', shipping: i.shipping,
  }));
}
