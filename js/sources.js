import { matches, queryShard, rowMatches, searchShards, searchWords, suggest, words } from './search.js';
import { plainQuery } from './ebay.js';
import { addFacts } from './facts.js';
import { salesReady, sportsCards } from './sales.js';

const cache = new Map();

async function getJSON(url, none = [404]) {
  if (!cache.has(url)) {
    const request = fetch(url, { headers: { Accept: 'application/json' } }).then(async (res) => {
      if (none.includes(res.status)) return null;
      if (!res.ok) throw new Error(`${res.status} from ${url}`);
      return res.json();
    });
    request.catch(() => cache.delete(url));
    cache.set(url, request);
  }
  return cache.get(url);
}

export const loadGames = () => getJSON('data/games.json');

export function fromRow([name, game, set, number, rarity, prices, id], names) {
  return {
    name, set, number, rarity, prices,
    game, gameName: names.get(game) ?? 'Card',
    image: `https://tcgplayer-cdn.tcgplayer.com/product/${id}_200w.jpg`,
    large: `https://tcgplayer-cdn.tcgplayer.com/product/${id}_in_1000x1000.jpg`,
    url: `https://www.tcgplayer.com/product/${id}`,
    source: 'TCGplayer', productId: id,
  };
}

/** A game's name as people type it: "Yu-Gi-Oh! yugioh", "Magic mtg". */
const typedNames = (id, name = '') => `${name} ${words(name).join('')} ${id === 1 ? 'mtg' : ''}`;

/**
 * Cards or sealed products from the daily snapshot. The index is by name, so a
 * search is read under up to three of its words and then checked in full.
 */
async function snapshot(folder, query, game, names) {
  const id = game === 'magic' ? '1' : game;
  const read = async (file) => (await getJSON(`data/${folder}${file}.json`)) ?? [];
  if (!query) return { rows: await read(`top/${id || 'all'}`), seen: [] };
  const gameWords = new Set([...names].flatMap(([key, name]) => words(typedNames(key, name))));
  const seen = (await Promise.all(searchShards(query, gameWords).map((k) => read(`search/${k}`)))).flat();
  const found = new Map();
  // Typing only a game's name, such as "pokemon", asks for that game.
  const asked = searchWords(query).join('');
  const named = [...names].find(([key, name]) => words(name).join('') === asked || (key === 1 && asked === 'mtg'));
  if (named && (!id || String(named[0]) === id)) for (const r of await read(`top/${named[0]}`)) found.set(r[6], r);
  for (const r of seen) {
    if ((!id || String(r[1]) === id) && rowMatches(r, query, typedNames(r[1], names.get(r[1])))) found.set(r[6], r);
  }
  return { rows: [...found.values()], seen: seen.filter((r) => !id || String(r[1]) === id).map((r) => r[0]) };
}

const SCRYFALL = 'https://api.scryfall.com/cards/search';

async function scryfall(terms, pages) {
  const q = encodeURIComponent(terms ? `${terms} game:paper` : 'usd>=500 game:paper');
  const found = [];
  let more = false;
  for (let page = 1; page <= pages; page += 1) {
    // Scryfall answers 404 for no cards and 400 for a search it cannot read.
    const body = await getJSON(`${SCRYFALL}?q=${q}&unique=prints&order=usd&dir=desc&page=${page}`, [400, 404]);
    found.push(...(body?.data ?? []));
    more = Boolean(body?.has_more);
    if (!more) break;
  }
  return { found, more };
}

export function fromScryfall(c) {
  const face = c.image_uris ?? c.card_faces?.[0]?.image_uris ?? {};
  const prices = [['Normal', c.prices.usd], ['Foil', c.prices.usd_foil], ['Etched', c.prices.usd_etched]]
    .filter(([, v]) => v != null).map(([k, v]) => [k, Number(v)]);
  return {
    // Two-faced cards have a real picture on the back.
    back: c.card_faces?.[1]?.image_uris?.large ?? null, setCode: c.set,
    name: c.name, set: c.set_name, number: c.collector_number,
    rarity: c.rarity.replace(/^./, (l) => l.toUpperCase()), prices,
    game: 'magic', gameName: 'Magic',
    image: face.normal, large: face.large ?? face.normal,
    url: c.scryfall_uri, source: 'Scryfall', productId: c.tcgplayer_id,
  };
}

/** Magic cards from Scryfall, which searches names only, so set words are checked here. */
async function magic(query, pages) {
  const typed = searchWords(query).filter((w) => !['magic', 'gathering', 'mtg'].includes(w));
  const clean = plainQuery(query).replace(/[:=<>/\\!~]/g, ' ').replace(/(^|\s)-+/g, ' ').trim();
  if (query && !typed.length) return { cards: [], more: false };
  let { found, more } = await scryfall(typed.length === words(clean).length ? clean : typed.join(' '), pages);
  for (let n = typed.length - 1; !found.length && n >= 1 && n >= typed.length - 3; n -= 1) {
    ({ found, more } = await scryfall(typed.slice(0, n).join(' '), pages));
    found = found.filter((c) => matches(`${c.name} ${c.set_name} ${c.set} ${c.collector_number} ${c.rarity} ${c.prices.usd_foil ? 'foil' : ''}`, typed.join(' ')));
  }
  const cards = found.map(fromScryfall);
  return { cards, more: more && cards.length > 0 };
}

/**
 * Returns { cards, failed, limited, more, instead }. One broken source does not
 * blank the page; "instead" is a corrected spelling when nothing was found.
 */
export async function search(query, game, names, kind = 'all') {
  const none = { cards: [], failed: [], limited: false, monthly: false, more: false, instead: null };
  if (query && !queryShard(query)) return none;
  const seen = [];
  const fromSnapshot = async (folder, extra) => {
    const result = await snapshot(folder, query, game, names);
    seen.push(...result.seen);
    return { cards: result.rows.map((r) => ({ ...fromRow(r, names), ...extra })) };
  };
  const jobs = [];
  const cardsToo = kind !== 'sealed';
  if (kind !== 'cards' && game !== 'other') jobs.push(['boxes and packs', fromSnapshot('sealed/', { sealed: true })]);
  if (cardsToo && game !== 'magic' && game !== 'other') jobs.push(['card prices', fromSnapshot('', {})]);
  if (cardsToo && (game === 'magic' || !game)) jobs.push(['Magic prices', magic(query, game === 'magic' ? 3 : 1)]);
  if (game === 'other' && salesReady()) jobs.push(['sports sales', sportsCards(query, kind).then((cards) => ({ cards }))]);
  const settled = await Promise.allSettled(jobs.map((j) => j[1]));
  const done = settled.filter((s) => s.status === 'fulfilled').map((s) => s.value);
  const cards = done.flatMap((d) => d.cards);
  addFacts(cards.filter((c) => !c.facts));
  const instead = cards.length || !query || game === 'other' ? null : suggest(query, seen);
  // A name no card game knows is probably a player. Asking only then saves the
  // monthly allowance of sports searches.
  if (!game && query && salesReady() && !cards.length && done.length === jobs.length) {
    const sports = await search(query, 'other', names, kind);
    return { ...sports, instead: sports.cards.length ? null : instead };
  }
  return {
    cards, instead,
    failed: jobs.filter((_, i) => settled[i].status === 'rejected').map((j) => j[0]),
    limited: settled.some((s) => s.reason?.limited),
    monthly: settled.some((s) => s.reason?.monthly),
    more: done.some((d) => d.more),
  };
}

/** Every set that can be browsed: [id, game, name, cards]. Magic sets come from Scryfall. */
export async function loadSetList(names) {
  const [own, magicSets] = await Promise.all([
    getJSON('data/sets/index.json').then((l) => (l ?? []).map(([id, game, name, total]) => ({ id, game, gameName: names.get(game) ?? 'Card', name, total }))),
    getJSON('https://api.scryfall.com/sets').then((l) => (l?.data ?? []).filter((s) => s.card_count > 2 && !s.digital && !['token', 'memorabilia', 'minigame'].includes(s.set_type))
      .map((s) => ({ id: `mtg-${s.code}`, game: 'magic', gameName: 'Magic', name: s.name, total: s.card_count, date: s.released_at }))).catch(() => []),
  ]);
  return [...own, ...magicSets];
}

/** The cards of one set. */
export async function loadSet(id, names) {
  if (id.startsWith('mtg-')) {
    const cards = [];
    for (let page = 1; page <= 8; page += 1) {
      const body = await getJSON(`${SCRYFALL}?q=${encodeURIComponent(`e:${id.slice(4)} game:paper`)}&unique=prints&order=set&page=${page}`, [400, 404]);
      cards.push(...(body?.data ?? []).map(fromScryfall));
      if (!body?.has_more) break;
    }
    return addFacts(cards);
  }
  return addFacts(((await getJSON(`data/sets/${id}.json`)) ?? []).map((r) => fromRow(r, names)));
}
