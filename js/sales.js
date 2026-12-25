// Sports cards built from their past sales.
import { SPORTS_API } from './config.js';
import { matches, words } from './search.js';
import { plainQuery } from './ebay.js';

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

/** Group sales into cards. Each grade is its own card, because prices differ so much. */
export function cardsFromSales(sales, query) {
  const fits = sales.filter((s) => matches(`${s.title} ${s.card?.name ?? ''} ${s.card?.set ?? ''} ${s.parallel ?? ''}`, query));
  const groups = new Map();
  for (const sale of fits) {
    const key = [sale.card?.id ?? words(sale.title).sort().join(' '), sale.parallel ?? '', sale.grade ?? ''].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(sale);
  }
  return [...groups.values()].map((group) => {
    const recent = [...group].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
    const [last] = recent;
    const grade = last.grade ?? 'Ungraded';
    const image = safe(recent.find((s) => safe(s.image))?.image);
    return {
      name: last.card ? [last.card.name, last.parallel].filter(Boolean).join(', ') : last.title,
      set: last.card?.set ?? '', number: last.card?.number ?? '', rarity: grade,
      // The middle of the latest three sales, so one odd sale does not set the price.
      prices: [[`${grade}, typical recent sale`, Number(middle(recent.slice(0, 3).map((s) => s.price)).toFixed(2))]],
      game: 'other', gameName: 'Sports',
      image, large: image?.replace(/s-l\d+\./, 's-l500.') ?? null,
      url: null, source: 'CardSight AI',
      history: { [grade]: daily(group) },
      sales: recent.slice(0, 5).map((s) => ({ ...s, url: safe(s.url) })),
      count: group.length,
    };
  });
}

export async function sportsCards(query) {
  const q = plainQuery(query);
  if (q.length < 3) return [];
  const res = await fetch(`${SPORTS_API}/sales?${new URLSearchParams({ q: q.slice(0, 100) })}`);
  if (!res.ok) throw new Error(`sports helper answered ${res.status}`);
  return cardsFromSales((await res.json()).sales, q);
}
