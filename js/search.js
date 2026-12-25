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

const GENERIC = new Set(['card', 'cards', 'price', 'prices', 'tcg', 'ccg', 'worth', 'value', 'cost']);

/** Words of a search, without fillers like "card" when something else is left. */
export function searchWords(query) {
  const all = words(query);
  const useful = all.filter((w) => !GENERIC.has(w));
  return useful.length ? useful : all;
}

/** A card number such as "4/102" or "004/102", with leading zeros removed. */
const plainNumber = (s) => s.toLowerCase().replace(/\b0+(?=\w)/g, '').replace(/\s/g, '');

/** Does a stored row fit the search? Looks at name, set, number, rarity, finish and game. */
export function rowMatches(row, query, gameName = '') {
  const [name, , set, number, rarity, prices] = row;
  const typed = query.match(/[a-z]*\d+\s*\/\s*[a-z]*\d+/i)?.[0];
  if (typed && plainNumber(String(number)) !== plainNumber(typed)) return false;
  const rest = searchWords(typed ? query.replace(typed, ' ') : query).join(' ');
  return matches([name, set, number, rarity, gameName, ...prices.map((p) => p[0])].join(' '), rest);
}

/** Index files worth reading for a search: the longest words first, game names last. */
export function searchShards(query, gameWords = new Set()) {
  const useful = searchWords(query.replace(/[a-z]*\d+\s*\/\s*[a-z]*\d+/gi, ' ')).filter((w) => w.length > 1 && !STOP.has(w));
  const own = useful.filter((w) => !gameWords.has(w)).sort((a, b) => b.length - a.length);
  return [...new Set((own.length ? own : useful).map((w) => w.slice(0, 2)))].slice(0, 3);
}

/** Edits needed to turn one word into another, counting a swap of neighbours as one. */
export function distance(a, b) {
  let [before, last] = [[], Array.from({ length: b.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    [before, last] = [last, row];
  }
  return last[b.length];
}

const slack = (word) => (word.length > 7 ? 2 : word.length > 3 ? 1 : 0);

/** Like matches(), but forgives a slip or two in longer words. */
export function nearlyMatches(text, query) {
  const have = words(text);
  return searchWords(query).every((q) => STOP.has(q) || have.some((w) => w.startsWith(q) || distance(q, w) <= slack(q)));
}

/** Correct misspelled words using the names in the index, or return null. */
export function suggest(query, names) {
  const count = new Map();
  for (const name of names) for (const w of words(name)) count.set(w, (count.get(w) ?? 0) + 1);
  const list = [...count.keys()];
  let changed = false;
  const fixed = searchWords(query).map((q) => {
    if (count.has(q) || !slack(q) || list.some((w) => w.startsWith(q))) return q;
    const best = list.filter((w) => w.slice(0, 2) === q.slice(0, 2) && Math.abs(w.length - q.length) <= 2)
      .map((w) => [w, distance(q, w)]).filter(([, d]) => d <= slack(q))
      .sort((a, b) => a[1] - b[1] || count.get(b[0]) - count.get(a[0]))[0];
    if (!best) return q;
    changed = true;
    return best[0];
  });
  // Only offer a correction that leads somewhere.
  const query2 = fixed.join(' ');
  return changed && names.some((n) => matches(n, query2)) ? query2 : null;
}
