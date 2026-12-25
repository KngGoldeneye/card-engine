// Sports cards built from their past sales.
import { SPORTS_API } from './config.js';
import { matches, nearlyMatches, words } from './search.js';
import { plainQuery } from './ebay.js';
import { isSealedSale, sealedKey } from './sealed.js';
import { addSports } from './sport-of.js';

export const salesReady = (api = SPORTS_API) => Boolean(api);

const middle = (numbers) => {
  const sorted = [...numbers].sort((a, b) => a - b);
  const m = sorted.length >> 1;
  return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
};
const safe = (address) => (/^https:\/\//.test(address ?? '') ? address : null);

/** One point per day, so several sales on a day share their middle price. */
function daily(sales) {
  const days = new Map();
  for (const s of sales) if (s.date) days.set(s.date, [...(days.get(s.date) ?? []), s.price]);
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, prices]) => ({ date, price: Number(middle(prices).toFixed(2)) }));
}

const JUNK = /\b(reprints?|rp|custom|proxy|digital|lots?|facsimile|novelty|you pick|pick your|complete set|(?:box|case|group|pack|player|team) breaks?|random team|art card|empty)\b/i;
// Words that make two cards with the same number different cards.
const VARIANT = /^(silver|gold|golden|red|blue|green|purple|orange|pink|black|white|yellow|bronze|platinum|teal|aqua|sepia|rainbow|foil|refractor|xfractor|superfractor|holo|holographic|prizm|prizms|wave|shimmer|mojo|lava|ice|cracked|disco|scope|velocity|hyper|ultraviolet|acetate|exclusive|exclusives|clear|cut|canvas|auto|autos|autograph|autographed|autographs|signed|signature|signatures|patch|jersey|relic|memorabilia|printing|plate|sticker|variation|jumbo|oversized|mini|error|topps|bowman|panini|fleer|donruss|leaf|score|hoops|skybox|chrome|select|mosaic|optic|sapphire|update|mvp|spx|artifacts|opc|authentic|star)$/;
const SAME = { autos: 'auto', autograph: 'auto', autographed: 'auto', autographs: 'auto', signed: 'auto', signature: 'auto', signatures: 'auto', holographic: 'holo', prizms: 'prizm', exclusives: 'exclusive', golden: 'gold' };

/** The grade the service read, or else the one written in the title. */
export function gradeOf(sale) {
  if (sale.grade) return sale.grade;
  const m = sale.title.match(/\b(PSA|BGS|BVG|BCCG|SGC|CGC|CSG|TAG|HGA|GMA|AGS)\s*(?:GEM\s*(?:MT|MINT)?|MINT|NM-?MT|PRISTINE)?\s*(10|[1-9](?:\.5)?)(?![\d/.])/i);
  return m ? `${m[1].toUpperCase()} ${m[2]}` : 'Ungraded';
}

const numberOf = (title) => title.match(/#\s?([a-z]{0,4}-?\d+[a-z]?)\b(?!\s?\/)/i)?.[1].toLowerCase().replace('-', '') ?? '';

/**
 * What makes a sale the same card as another. Listings the service could not place
 * are matched on year, card number, print run and variant words from the title.
 */
export function saleKey(sale) {
  if (isSealedSale(sale.title)) return `sealed|${sealedKey(sale.title)}`;
  const grade = gradeOf(sale);
  if (sale.card) return [sale.card.id, sale.parallel ?? '', grade].join('|');
  const title = sale.title.toLowerCase().replace(/ultra[\s-]violet/g, 'ultraviolet').replace(/upper deck/g, 'upperdeck');
  const number = numberOf(title);
  if (!number) return [words(title).sort().join(' '), grade].join('|');
  const year = title.match(/\b(?:19|20)\d\d\b/)?.[0] ?? '';
  const run = title.match(/\/\s?(\d{1,4})\b/)?.[1] ?? '';
  const variant = [...new Set(words(title).filter((w) => VARIANT.test(w)).map((w) => SAME[w] ?? w))].sort().join(' ');
  return [year, number, run, variant, grade].join('|');
}

/** Group sales into cards. Each grade is its own card, because prices differ so much. */
export function cardsFromSales(sales, query) {
  const text = (s) => `${s.title} ${s.card?.name ?? ''} ${s.card?.set ?? ''} ${s.parallel ?? ''}`.replace(/ultra[\s-]violet/gi, 'ultraviolet');
  const usable = sales.filter((s) => !JUNK.test(s.title));
  let fits = usable.filter((s) => matches(text(s), query));
  if (!fits.length) fits = usable.filter((s) => nearlyMatches(text(s), query)); // a misspelled name
  const groups = new Map();
  for (const sale of fits) {
    const key = saleKey(sale);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(sale);
  }
  return [...groups].map(([key, group]) => {
    const recent = [...group].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
    const [last] = recent;
    const sealed = isSealedSale(last.title);
    const grade = sealed ? 'Box or pack' : gradeOf(last);
    const image = safe(recent.find((s) => safe(s.image))?.image);
    const name = last.card && !sealed ? [last.card.name, last.parallel].filter(Boolean).join(', ') : last.title;
    const wanted = last.card && !sealed ? `${last.card.name} ${last.card.set.replace(/ Base Set$/, '')} ${last.parallel ?? ''} ${last.card.number}` : last.title;
    return {
      key, name,
      sealed,
      set: (!sealed && last.card?.set) || '', number: (!sealed && last.card?.number) || '', rarity: grade,
      // The middle of the latest three sales, so one odd sale does not set the price.
      prices: [[`${grade}, typical recent sale`, Number(middle(recent.slice(0, 3).map((s) => s.price)).toFixed(2))]],
      game: 'other', gameName: 'Sports',
      image, large: image?.replace(/s-l\d+\./, 's-l500.') ?? null,
      url: null, source: 'CardSight AI',
      history: { [grade]: daily(group) },
      found: group,
      sales: recent.slice(0, 5).map((s) => ({ ...s, url: safe(s.url) })),
      count: group.length,
      wanted: plainQuery(`${wanted.replace(/#/g, ' ')} ${last.card && grade !== 'Ungraded' ? grade : ''}`).slice(0, 100),
    };
  });
}

let sets = null;
/** Every known sports set, by sport. Fetched once. */
export function loadSets() {
  sets ??= fetch('sports-sets.json').then((res) => {
    if (!res.ok) throw new Error(`${res.status} from sports-sets.json`);
    return res.json();
  });
  sets.catch(() => { sets = null; });
  return sets;
}

/** The first search for a popular player can time out, and then work a moment later. */
export async function askHelper(query, pause = 1500, kind = 'sales') {
  const ask = () => fetch(`${SPORTS_API}/${kind}?${new URLSearchParams({ q: query.slice(0, 100) })}`).catch(() => null);
  let res = await ask();
  if (!res || res.status >= 500) {
    await new Promise((r) => setTimeout(r, pause));
    res = await ask();
  }
  if (!res?.ok) throw Object.assign(new Error(`sports helper answered ${res?.status}`), { limited: res?.status === 429 });
  const body = await res.json();
  return kind === 'sales' ? body.sales : body;
}

/** Search for this one card, which reaches further back than a search for the player. */
export async function olderSales(card) {
  const seen = new Map(card.found.map((s) => [s.url ?? s.title + s.date, s]));
  for (const s of await askHelper(card.wanted)) if (!JUNK.test(s.title) && saleKey(s) === card.key) seen.set(s.url ?? s.title + s.date, s);
  card.found = [...seen.values()];
  card.count = card.found.length;
  card.history = { [card.rarity]: daily(card.found) };
}

export async function sportsCards(query, kind = 'all') {
  const q = plainQuery(query);
  if (q.length < 3) return [];
  const [sales, sets] = await Promise.all([askHelper(kind === 'sealed' && !/\b(box|pack|case|sealed)/i.test(q) ? `${q} sealed box` : q), loadSets().catch(() => ({}))]);
  const found = cardsFromSales(sales, q).filter((c) => kind === 'all' || c.sealed === (kind === 'sealed'));
  return addSports(found, q, sets);
}

const plainName = (card) => card.name.replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\s-\s+[\w/-]*\d[\w/-]*\s*$/, ' ');
const bare = (w) => w.replace(/^0+(?=\d)/, '');

/** "Charizard - 004/102 (Holo)" becomes "Charizard 4/102", the way sellers write it. */
export const listingQuery = (card) => card.wanted
  ?? (card.sealed ? plainQuery(`${card.name} ${card.gameName}`).slice(0, 100) : null)
  ?? plainQuery([plainName(card), [...specials(card.name)].join(' '), (card.gameName !== 'Magic' && card.number?.replace(/\b0+(?=\d)/g, '')) || `${card.set} ${card.gameName}`].join(' ')).slice(0, 100);

// Special versions share a number with the ordinary card but not its price.
const SPECIAL = /\b(sp|gold|golden|silver|manga|alt|super|parallel|red|wanted|serial|serialized|numbered|championship|champion|winner|finalist|regionals?|judge|promo|prerelease|staff|stamped|shadowless|1st|first|jumbo|oversized|signed|textured|enchanted|error|secret|full|rainbow|borderless|showcase|retro|etched|anniversary|treasure)\b/g;
const specials = (text) => new Set((text.toLowerCase().replace(/altern(?:ate|ative)|alt[\s-]art/g, 'alt').match(SPECIAL) ?? [])
  .map((w) => ({ golden: 'gold', parallel: 'alt', first: '1st', serialized: 'serial', numbered: 'serial', champion: 'championship', regional: 'regionals' }[w] ?? w)));

/** Whether a title names the same special version, or none for an ordinary card. */
export function sameVersion(title, card) {
  const about = `${card.name} ${card.set ?? ''} ${card.rarity ?? ''}`;
  const named = specials(title);
  const all = specials(about);
  // The set and rarity may explain a word, but only the name can demand one.
  return [...specials(card.name)].every((w) => named.has(w)) && [...named].every((w) => all.has(w));
}

/** Keep only listings that are this card, and split Buy It Now from auctions. */
export function sortListings(listings, card) {
  const name = words(plainName(card)).map(bare);
  const number = words((card.number ?? '').split('/')[0]).map(bare);
  const byTitle = (s) => saleKey({ title: s.title, grade: s.grade });
  const known = new Set((card.found ?? []).map(byTitle)); // how sellers described this card before
  // Metal copies and anniversary reprints carry the original card's number.
  const copies = /\b(metal|celebrations|classic collection|25th|30th|30c)\b/i;
  const foreign = /\b(japan|japanese|jpn?|korean|chinese|german|french|italian|spanish)\b/i;
  const setWords = words(card.set ?? '').filter((w) => !['edition', 'the', 'of', 'set', 'and', 'limited'].includes(w));
  const fits = listings.filter((l) => {
    if (JUNK.test(l.title)) return false;
    if (card.key) return saleKey(l) === card.key || known.has(byTitle(l));
    if (copies.test(l.title) && !copies.test(`${card.name} ${card.set}`)) return false;
    if (foreign.test(l.title) && !/japan/i.test(card.gameName)) return false;
    if (card.sealed) return words(card.name).every((w) => words(l.title).includes(w)) && /case/i.test(l.title) === /case/i.test(card.name);
    if (isSealedSale(l.title) || !sameVersion(l.title, card)) return false;
    const title = words(l.title).map(bare);
    // Magic sellers name the set instead of the card number.
    return [...name, ...(card.gameName === 'Magic' ? setWords : number)].every((w) => title.includes(w));
  }).map((l) => ({ ...l, url: safe(l.url), grade: gradeOf(l) }));
  const buy = fits.filter((l) => !l.auction).sort((a, b) => a.price - b.price);
  const groups = [['Ungraded', buy.filter((l) => l.grade === 'Ungraded')], ['Graded', buy.filter((l) => l.grade !== 'Ungraded')]]
    .filter(([, g]) => g.length)
    .map(([label, g]) => ({ label: card.key ? card.rarity : label, count: g.length, low: g[0].price, middle: middle(g.map((l) => l.price)) }));
  return { buy, groups, auctions: fits.filter((l) => l.auction).sort((a, b) => (a.date ?? '9').localeCompare(b.date ?? '9')) };
}

export async function forSale(card) {
  const { sales, asOf } = await askHelper(listingQuery(card), 1500, 'listings');
  return { asOf, ...sortListings(sales, card) };
}
