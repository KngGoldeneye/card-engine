import { matches, queryShard, words } from './search.js';
import { salesReady, sportsCards } from './sales.js';

const cache = new Map();

async function getJSON(url) {
  if (!cache.has(url)) {
    const request = fetch(url, { headers: { Accept: 'application/json' } }).then(async (res) => {
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`${res.status} from ${url}`);
      return res.json();
    });
    request.catch(() => cache.delete(url));
    cache.set(url, request);
  }
  return cache.get(url);
}

export const loadGames = () => getJSON('data/games.json');

function fromRow([name, game, set, number, rarity, prices, id], names) {
  return {
    name, set, number, rarity, prices,
    game, gameName: names.get(game) ?? 'Card',
    image: `https://tcgplayer-cdn.tcgplayer.com/product/${id}_200w.jpg`,
    large: `https://tcgplayer-cdn.tcgplayer.com/product/${id}_in_1000x1000.jpg`,
    url: `https://www.tcgplayer.com/product/${id}`,
    source: 'TCGplayer', productId: id,
  };
}

/** Every game except Magic, from the daily snapshot. */
async function sealedProducts(query, game, names) {
  // Shoppers type the game too, as in "pokemon booster box", but product names leave it out.
  const inGame = new Set([...names.values()].flatMap(words));
  const own = words(query).filter((w) => !inGame.has(w)).join(' ');
  const shard = queryShard(own) ?? queryShard(query);
  const id = game === 'magic' ? '1' : game;
  const file = shard ? `data/sealed/search/${shard}.json` : `data/sealed/top/${id || 'all'}.json`;
  return ((await getJSON(file)) ?? [])
    .filter((r) => (!id || String(r[1]) === id) && matches(`${r[0]} ${r[2]} ${names.get(r[1]) ?? ''}`, query))
    .map((r) => ({ ...fromRow(r, names), sealed: true }));
}

async function snapshot(query, game, names) {
  const shard = queryShard(query);
  const file = shard ? `data/search/${shard}.json` : `data/top/${game || 'all'}.json`;
  const rows = (await getJSON(file)) ?? [];
  return rows
    .filter((r) => (!game || String(r[1]) === game) && matches(r[0], query))
    .map((r) => fromRow(r, names));
}

/** Magic, live from Scryfall. */
async function magic(query) {
  const terms = query.replace(/["():=<>]/g, ' ').trim();
  const q = encodeURIComponent(terms ? `${terms} game:paper` : 'usd>=500 game:paper');
  const body = await getJSON(`https://api.scryfall.com/cards/search?q=${q}&unique=prints&order=usd&dir=desc`);
  return (body?.data ?? []).map((c) => {
    const face = c.image_uris ?? c.card_faces?.[0]?.image_uris ?? {};
    const prices = [['Normal', c.prices.usd], ['Foil', c.prices.usd_foil], ['Etched', c.prices.usd_etched]]
      .filter(([, v]) => v != null).map(([k, v]) => [k, Number(v)]);
    return {
      name: c.name, set: c.set_name, number: c.collector_number,
      rarity: c.rarity.replace(/^./, (l) => l.toUpperCase()), prices,
      game: 'magic', gameName: 'Magic',
      image: face.normal, large: face.large ?? face.normal,
      url: c.scryfall_uri, source: 'Scryfall', productId: c.tcgplayer_id,
    };
  });
}

/** Returns { cards, failed } so one broken source does not blank the page. */
export async function search(query, game, names, kind = 'all') {
  const jobs = [];
  const cardsToo = kind !== 'sealed';
  if (kind !== 'cards' && game !== 'other') jobs.push(['boxes and packs', sealedProducts(query, game, names)]);
  if (cardsToo && game !== 'magic' && game !== 'other') jobs.push(['the daily price snapshot', snapshot(query, game, names)]);
  if (cardsToo && (game === 'magic' || !game)) jobs.push(['Magic prices', magic(query)]);
  if (game === 'other' && salesReady()) jobs.push(['sports sales', sportsCards(query, kind)]);
  const settled = await Promise.allSettled(jobs.map((j) => j[1]));
  // A name no card game knows is probably a player. Asking only then saves the
  // monthly allowance of sports searches.
  if (!game && query && salesReady() && settled.every((s) => s.status === 'fulfilled' && !s.value.length)) return search(query, 'other', names, kind);
  return {
    cards: settled.flatMap((s) => (s.status === 'fulfilled' ? s.value : [])),
    failed: jobs.filter((_, i) => settled[i].status === 'rejected').map((j) => j[0]),
    limited: settled.some((s) => s.reason?.limited),
  };
}
