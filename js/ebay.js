// Links to eBay searches.

/** eBay reads brackets, quotes and commas as search commands, so drop them. */
export const plainQuery = (s) => s.replace(/[()[\]{}"“”,*]/g, ' ').replace(/\s+/g, ' ').trim();

/** eBay search for sports cards that honours the price filters and sort order.
 *  The sport is only used without a name: many sellers leave it out. */
export function sportsLink({ query, sport, grade, min, max, sort, sold }) {
  const words = [plainQuery(query) || sport, grade].filter(Boolean).join(' ');
  const params = new URLSearchParams({ _nkw: words, _sacat: '261328' });
  if (min) params.set('_udlo', min);
  if (max) params.set('_udhi', max);
  if (sold) { params.set('LH_Sold', '1'); params.set('LH_Complete', '1'); }
  // Newest sales are the best guide to value, so sold prices keep date order.
  else if (sort !== 'name') params.set('_sop', sort === 'low' ? '15' : '16');
  return `https://www.ebay.com/sch/i.html?${params}`;
}
