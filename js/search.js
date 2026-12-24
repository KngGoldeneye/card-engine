// Pure search logic, shared by the site and the data build.
// A card row is [name, gameId, set, number, rarity, [[finish, price]...], productId].

const STOP = new Set(['the', 'of', 'and', 'a', 'an', 'to', 'in']);

export const normalize = (s) =>
  String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, '');

export const words = (s) => normalize(s).split(/[^a-z0-9]+/).filter(Boolean);

/** Two-letter index files a card name belongs to. */
export function shardKeys(name) {
  return [...new Set(words(name).filter((w) => w.length > 1 && !STOP.has(w)).map((w) => w.slice(0, 2)))];
}

/** The one index file to fetch for a query, or null if the query is too short. */
export function queryShard(query) {
  const useful = words(query).filter((w) => w.length > 1 && !STOP.has(w));
  if (!useful.length) return null;
  return useful.sort((a, b) => b.length - a.length)[0].slice(0, 2);
}

/** Every query word must start some word of the name. */
export function matches(name, query) {
  const have = words(name);
  return words(query).every((q) => STOP.has(q) || have.some((w) => w.startsWith(q)));
}

/** eBay reads brackets, quotes and commas as search commands, so drop them. */
export const plainQuery = (s) => s.replace(/[()[\]{}"“”,*]/g, ' ').replace(/\s+/g, ' ').trim();

export function bestPrice(card) {
  const values = card.prices.map((p) => p[1]).filter((n) => n > 0);
  return values.length ? Math.max(...values) : null;
}

export function applyFilters(cards, { min, max, rarity, set, pricedOnly }) {
  return cards.filter((card) => {
    const price = bestPrice(card);
    if (pricedOnly && price === null) return false;
    if (min != null && (price === null || price < min)) return false;
    if (max != null && (price === null || price > max)) return false;
    if (rarity && card.rarity !== rarity) return false;
    if (set && card.set !== set) return false;
    return true;
  });
}

export function sortCards(cards, order) {
  const byName = (a, b) => a.name.localeCompare(b.name);
  const price = (c, missing) => bestPrice(c) ?? missing;
  const sorters = {
    high: (a, b) => price(b, -1) - price(a, -1) || byName(a, b),
    low: (a, b) => price(a, Infinity) - price(b, Infinity) || byName(a, b),
    name: byName,
  };
  return [...cards].sort(sorters[order] ?? sorters.high);
}
