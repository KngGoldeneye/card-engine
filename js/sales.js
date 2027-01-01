// Sports cards built from their past sales.
import { SPORTS_API } from './config.js';
import { monthlyLimit } from './limit.js';
import { matches, nearlyMatches, words } from './search.js';
import { plainQuery } from './ebay.js';
import { isSealedSale, sealedKey } from './sealed.js';
import { addSports, CLUES } from './sport-of.js';
import { addFacts } from './facts.js';
import { runInQuery } from './suggest.js';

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

const GRADE = /\b(PSA|BGS|BVG|BCCG|SGC|CGC|CSG|TAG|HGA|GMA|AGS)\s*(?:GEM\s*(?:MT|MINT)?|MINT|NM-?MT|PRISTINE)?\s*(10|[1-9](?:\.5)?)(?![\d/.])/i;

const BRANDS = /^(topps|bowman|panini|fleer|donruss|leaf|score|hoops|skybox|chrome|select|mosaic|optic|sapphire|update|mvp|spx|artifacts|opc|authentic|star|prizm|prizms)$/;
/** The words of a title that name a special version, such as "gold refractor". */
const variantWords = (title) => [...new Set(words(title).filter((w) => VARIANT.test(w) && !BRANDS.test(w)).map((w) => SAME[w] ?? w))].join(' ');

/** The grade the service read, or else the one written in the title. */
export function gradeOf(sale) {
  if (sale.grade) return sale.grade;
  const m = sale.title.match(GRADE);
  if (m) return `${m[1].toUpperCase()} ${m[2]}`;
  // Slabs without a number, and signed copies, are not ordinary ungraded cards.
  if (/\b(psa\/dna|jsa|signed|autographed|in[- ]person auto)\b/i.test(sale.title) && !/auto|sign/i.test(`${sale.parallel ?? ''} ${sale.card?.set ?? ''}`)) return 'Signed';
  if (/\b(PSA|BGS|BVG|SGC|CGC)\b.{0,12}\b(auth|authentic|altered)\b|\bminimum size\b/i.test(sale.title)) return 'Authentic';
  return 'Ungraded';
}

/** Ungraded first, then PSA from 10 down, then the other graders. */
export function gradeOrder(a, b) {
  const place = (g) => (g === 'Ungraded' ? 0 : g.startsWith('PSA ') ? 1 : g.startsWith('1st Edition') ? 2 : 3);
  const [, companyA, gradeA] = a.match(/^(.*?)\s*([\d.]*)$/);
  const [, companyB, gradeB] = b.match(/^(.*?)\s*([\d.]*)$/);
  return place(a) - place(b) || companyA.localeCompare(companyB) || Number(gradeB) - Number(gradeA);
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
  if (!number) return [words(title.replace(GRADE, ' ').replace(/\bgem\b|\bmint\b/g, ' ')).sort().join(' '), grade].join('|');
  const year = title.match(/\b(?:19|20)\d\d\b/)?.[0] ?? '';
  const run = title.match(/\/\s?(\d{1,4})\b/)?.[1] ?? '';
  const variant = [...new Set(words(title).filter((w) => VARIANT.test(w)).map((w) => SAME[w] ?? w))].sort().join(' ');
  return [year, number, run, variant, grade].join('|');
}

const TEAMS = new Set(Object.values(CLUES).join(' ').split(' '));
const PLAIN = new Set(`rc rookie rookies star hof card cards the a of and mint nm ex vg good sharp nice looking clean raw ungraded graded condition
  see pics photos psa bgs sgc cgc bvg csg gem mt nrmt or better great rare base set hot invest mvp goat legend sp ssp los angeles new york
  san francisco golden state chicago boston seattle kansas city dallas toronto edmonton st louis tampa bay miami denver houston philadelphia`.split(/\s+/));

/**
 * Listings the service could not place often describe a card it did place. Join
 * them when the title names that card and says nothing that could set it apart.
 */
function knownCards(sales) {
  const bases = new Map();
  for (const s of sales) if (s.card && !s.parallel && !isSealedSale(s.title)) bases.set(s.card.id, s.card);
  const known = [...bases.values()].map((card) => ({
    card, year: card.set.slice(0, 4), number: card.number.toLowerCase().replace('-', ''),
    needs: [...words(card.name), ...words(card.set.replace(/^\d{4}(-\d\d)?/, '')).filter((w) => w !== 'base' && w !== 'set')],
  }));
  return known;
}

function placeSales(sales) {
  const known = knownCards(sales);
  return sales.map((s) => {
    if (s.card || isSealedSale(s.title)) return s;
    const title = s.title.toLowerCase().replace(GRADE, ' ');
    if (/\/\s?\d/.test(title.replace(/\b\d{4}\/\d\d\b/g, ''))) return s; // numbered copies are special
    const has = words(title.replace(/\b((?:19|20)\d\d)[-/]\d\d\b/g, '$1'));
    const number = numberOf(title);
    const fits = known.filter((k) => has.includes(k.year) && k.needs.every((w) => has.includes(w)) && (!number || number === k.number)
      && has.every((w) => k.needs.includes(w) || w === k.year || w === k.number || PLAIN.has(w) || TEAMS.has(w) || /^q\d+$/.test(w)));
    return fits.length === 1 ? { ...s, card: fits[0].card } : s;
  });
}

/** What one grade of a card sold for: price, graph and latest sales. */
function gradeInfo(grade, group, wanted) {
  const recent = [...group].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const image = safe(recent.find((s) => safe(s.image))?.image);
  return {
    grade,
    // The middle of the latest three sales, so one odd sale does not set the price.
    prices: [[`${grade}, typical recent sale`, Number(middle(recent.slice(0, 3).map((s) => s.price)).toFixed(2))]],
    ...(image ? { image, large: image.replace(/s-l\d+\./, 's-l500.') } : {}),
    history: { [grade]: daily(group) },
    found: group,
    sales: recent.slice(0, 5).map((s) => ({ ...s, url: safe(s.url) })),
    count: group.length,
    searched: false,
    wanted: plainQuery(wanted.replace(/#/g, ' ')).slice(0, 100),
  };
}

/** The same card at another grade. */
export const atGrade = (card, grade) => (card.grades?.[grade] ? { ...card, ...card.grades[grade] } : null);

/** Group sales into cards. A card starts at its ungraded price and holds its other grades. */
export function cardsFromSales(sales, query) {
  const text = (s) => `${s.title} ${s.card?.name ?? ''} ${s.card?.set ?? ''} ${s.parallel ?? ''}`.replace(/ultra[\s-]violet/gi, 'ultraviolet');
  const usable = sales.filter((s) => !JUNK.test(s.title));
  let fits = usable.filter((s) => matches(text(s), query));
  if (!fits.length) fits = usable.filter((s) => nearlyMatches(text(s), query)); // a misspelled name
  const bases = knownCards(fits);
  /** An unplaced version, such as a gold copy, still belongs to the card with its year, set and number. */
  const baseOf = (title) => {
    const has = words(title.replace(/\b((?:19|20)\d\d)[-/]\d\d\b/g, '$1'));
    const number = numberOf(title);
    const found = number ? bases.filter((k) => k.number === number && title.match(/\b(?:19|20)\d\d\b/)?.[0] === k.year && k.needs.every((w) => has.includes(w))) : [];
    return found.length === 1 ? found[0].card.id : null;
  };
  const cards = new Map(); // card -> key with grade -> sales
  for (const sale of placeSales(fits)) {
    const key = saleKey(sale);
    const card = isSealedSale(sale.title) ? key : key.slice(0, key.lastIndexOf('|'));
    if (!cards.has(card)) cards.set(card, new Map());
    const byGrade = cards.get(card);
    byGrade.set(key, [...(byGrade.get(key) ?? []), sale]);
  }
  return [...cards].map(([cardKey, byGrade]) => {
    const all = [...byGrade.values()].flat();
    const last = all[0];
    const sealed = isSealedSale(last.title);
    const known = last.card && !sealed;
    const grades = {};
    for (const [key, group] of byGrade) {
      const grade = sealed ? 'Box or pack' : gradeOf(group[0]);
      const wanted = known ? `${last.card.name} ${last.card.set.replace(/ Base Set$/, '')} ${last.parallel ?? ''} ${last.card.number} ${grade === 'Ungraded' ? '' : grade}` : group[0].title;
      grades[grade] = { ...gradeInfo(grade, group, wanted), key };
    }
    const card = {
      name: known ? [last.card.name, last.parallel].filter(Boolean).join(', ') : last.title.replace(sealed ? /$^/ : GRADE, '').replace(/\s+/g, ' ').trim(),
      sealed,
      set: (known && last.card.set) || '', number: (known && last.card.number) || '', rarity: '',
      game: 'other', gameName: 'Sports',
      image: null, large: null, url: null, source: 'CardSight AI',
      grades, allSales: all,
      cardId: known ? last.card.id : null, setId: (known && last.card.setId) || null, playerName: known ? last.card.name : '',
      parallel: known ? last.parallel ?? '' : '', variant: known || sealed ? '' : variantWords(last.title),
      family: sealed ? null : known ? last.card.id : baseOf(last.title) ?? cardKey,
    };
    return atGrade(card, Object.keys(grades).sort(gradeOrder)[0]);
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
  if (!res?.ok) {
    const monthly = res?.status === 429 && Boolean((await res.json().catch(() => null))?.monthly);
    if (monthly) monthlyLimit();
    throw Object.assign(new Error(`sports helper answered ${res?.status}`), { limited: res?.status === 429, monthly });
  }
  const body = await res.json();
  return kind === 'sales' ? body.sales : body;
}

/** Search for this one card, which reaches further back than a search for the player. */
export async function olderSales(card) {
  const seen = new Map(card.found.map((s) => [s.url ?? s.title + s.date, s]));
  const known = new Set([card.key, ...card.found.map((s) => saleKey({ title: s.title, grade: s.grade }))]);
  for (const s of await askHelper(card.wanted)) if (!JUNK.test(s.title) && known.has(saleKey(s))) seen.set(s.url ?? s.title + s.date, s);
  card.found = [...seen.values()];
  card.count = card.found.length;
  card.history = { [card.grade]: daily(card.found) };
  Object.assign(card.grades[card.grade], { found: card.found, count: card.count, history: card.history, searched: true });
}

export async function sportsCards(query, kind = 'all') {
  const { text, run } = runInQuery(query); // "Celebrini /99" or "Curry 1/1"
  const q = plainQuery(text);
  if (q.length < 3) return [];
  const asked = run ? `${q} ${run === 1 ? '1/1' : `/${run}`}` : q;
  const [sales, sets] = await Promise.all([askHelper(kind === 'sealed' && !/\b(box|pack|case|sealed)/i.test(q) ? `${q} sealed box` : asked), loadSets().catch(() => ({}))]);
  const found = cardsFromSales(sales, q).filter((c) => kind === 'all' || c.sealed === (kind === 'sealed'));
  const cards = addFacts(addSports(found, q, sets));
  return run ? cards.filter((c) => c.facts.run === run) : cards;
}

const isLorcana = (card) => /lorcana/i.test(card.gameName ?? '');
/** Lorcana sellers write "Anna #227", without the subtitle in "Anna - Ice Breaker". */
const character = (card) => plainName(card).split(' - ')[0];

const plainName = (card) => card.name.replace(/[([][^)\]]*[)\]]/g, ' ').replace(/\s-\s+[\w/-]*\d[\w/-]*\s*$/, ' ');
const bare = (w) => w.replace(/^0+(?=\d)/, '');

/** "Charizard - 004/102 (Holo)" becomes "Charizard 4/102", the way sellers write it. */
export const listingQuery = (card) => card.wanted
  ?? (card.sealed ? plainQuery(`${card.name} ${card.gameName}`).slice(0, 100) : gameQuery(card, true));

/** The shortest words that still name a game card: every extra word loses listings. */
function gameQuery(card, withNumber) {
  // "004/102" is sold as "4/102", but codes such as LOB-001 keep their zeros.
  const number = /\//.test(card.number ?? '') ? card.number.replace(/\b0+(?=\d)/g, '') : card.number ?? '';
  const where = card.gameName === 'Magic' ? mainSetWords(card).join(' ') : withNumber && number ? number : '';
  if (isLorcana(card)) return plainQuery(`lorcana ${character(card)} ${withNumber ? number.split('/')[0] : ''}`);
  return plainQuery([plainName(card).replace(/\s-\s/g, ' ').replace(/([a-z])-(?=[a-z])/gi, '$1 '), [...specials(card.name)].join(' '), where].join(' ')).slice(0, 90);
}

const mainSetWords = (card) => words(card.set ?? '').filter((w) => !['edition', 'the', 'of', 'set', 'and', 'limited'].includes(w));

// Special versions share a number with the ordinary card but not its price.
const SPECIAL = /\b(sp|gold|golden|silver|manga|alt|super|parallel|red|wanted|serial|serialized|numbered|championship|champion|winner|finalist|regionals?|judge|promo|prerelease|staff|stamped|shadowless|1st|first|jumbo|oversized|signed|textured|enchanted|error|secret|full|rainbow|borderless|showcase|retro|etched|anniversary|treasure)\b/g;
const specials = (text) => new Set((text.toLowerCase().replace(/altern(?:ate|ative)|alt[\s-]art/g, 'alt').match(SPECIAL) ?? [])
  .map((w) => ({ golden: 'gold', parallel: 'alt', first: '1st', serialized: 'serial', numbered: 'serial', champion: 'championship', regional: 'regionals' }[w] ?? w)));

/** Whether a title names the same special version, or none for an ordinary card. */
export function sameVersion(title, card) {
  const about = `${card.name} ${card.set ?? ''} ${card.rarity ?? ''} ${(card.finishes ?? []).join(' ')}`;
  const named = specials(title);
  const all = specials(about);
  // The set and rarity may explain a word, but only the name can demand one.
  return [...specials(card.name)].every((w) => named.has(w)) && [...named].every((w) => all.has(w));
}

/** A test for whether a listing or sale is this card. */
function fitsCard(card) {
  const name = words(plainName(card)).map(bare);
  const number = words((card.number ?? '').split('/')[0]).map(bare);
  const byTitle = (s) => saleKey({ title: s.title, grade: s.grade });
  const known = new Set((card.found ?? []).map(byTitle)); // how sellers described this card before
  // Metal copies and anniversary reprints carry the original card's number.
  const copies = /\b(metal|celebrations?|classic collection|25th|30th|30c)\b/i;
  const foreign = /\b(japan|japanese|jpn?|korean|chinese|german|french|italian|spanish)\b/i;
  return (l) => {
    if (JUNK.test(l.title)) return false;
    if (card.key) return saleKey(l) === card.key || known.has(byTitle(l));
    if (card.grade && gradeOf(l) !== card.grade) return false;
    if (copies.test(l.title) && !copies.test(`${card.name} ${card.set}`)) return false;
    // The first Pokémon set is from 1999, so a later year means a reprint.
    if (/^base set/i.test(card.set ?? '') && /\b20[12]\d\b/.test(l.title)) return false;
    if (foreign.test(l.title) && !/japan/i.test(card.gameName)) return false;
    if (card.sealed) return words(card.name).every((w) => words(l.title).includes(w)) && /case/i.test(l.title) === /case/i.test(card.name);
    if (isSealedSale(l.title) || !sameVersion(l.title, card)) return false;
    const title = words(l.title.replace(GRADE, ' ')).map(bare);
    if (isLorcana(card)) {
      const has = (list) => list.length > 0 && list.every((w) => title.includes(w));
      const who = words(character(card)).map(bare);
      return title.includes('lorcana') && has(who) && (has(number) || has(name.slice(who.length)));
    }
    // Magic sellers name the set instead of the card number.
    return [...name, ...(card.gameName === 'Magic' ? mainSetWords(card) : number)].every((w) => title.includes(w));
  };
}

/** Split the listings of this card into Buy It Now and auctions. */
export function sortListings(listings, card) {
  const fits = listings.filter(fitsCard(card)).map((l) => ({ ...l, url: safe(l.url), grade: gradeOf(l) }));
  const buy = fits.filter((l) => !l.auction).sort((a, b) => a.price - b.price);
  const groups = [['Ungraded', buy.filter((l) => l.grade === 'Ungraded')], ['Graded', buy.filter((l) => l.grade !== 'Ungraded')]]
    .filter(([, g]) => g.length)
    .map(([label, g]) => ({ label: card.grade ?? label, count: g.length, low: g[0].price, middle: middle(g.map((l) => l.price)) }));
  return { buy, groups, auctions: fits.filter((l) => l.auction).sort((a, b) => (a.date ?? '9').localeCompare(b.date ?? '9')) };
}

/** Sort graded sales of a game card by grade. */
export function gradesFrom(sales, card) {
  const byGrade = new Map();
  // 1st Edition copies are worth far more, so they get grades of their own.
  const finishes = card.prices?.map(([f]) => f) ?? [];
  const first = finishes.some((f) => /1st/.test(f)) && !/1st|first edition/i.test(`${card.name} ${card.set}`);
  for (const s of sales.filter(fitsCard({ ...card, finishes }))) {
    const plain = gradeOf(s);
    const grade = first && plain !== 'Ungraded' && /\b1st\b|first ed/i.test(s.title) ? `1st Edition ${plain}` : plain;
    if (grade !== 'Ungraded') byGrade.set(grade, [...(byGrade.get(grade) ?? []), s]);
  }
  // Keep the catalogue picture, and do not offer a second search for the same sales.
  return Object.fromEntries([...byGrade].map(([grade, group]) => {
    const { image, large, ...info } = gradeInfo(grade, group, `${listingQuery(card)} ${grade}`);
    return [grade, { ...info, searched: true }];
  }));
}

/** Look up what a game card sells for once graded. */
export async function findGrades(card) {
  const exact = `${gameQuery(card, true)} PSA`;
  const wide = gameQuery(card, false); // also finds BGS, CGC and the rest
  let sales = await askHelper(exact);
  let grades = gradesFrom(sales, card);
  // Sellers often leave the number out of the title or write it differently.
  if (Object.values(grades).reduce((n, g) => n + g.count, 0) < 5 && wide !== exact) {
    sales = [...new Map([...sales, ...await askHelper(wide)].map((s) => [s.url ?? s.title + s.date, s])).values()];
    grades = gradesFrom(sales, card);
  }
  card.grades = grades;
}

export async function forSale(card) {
  const { sales, asOf } = await askHelper(listingQuery(card), 1500, 'listings');
  return { asOf, ...sortListings(sales, card) };
}
