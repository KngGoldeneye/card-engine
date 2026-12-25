// Sports card sets, linked to their SportsCardsPro price pages.
import { words } from './search.js';

const SITE = 'https://www.sportscardspro.com';
const SPORTS = ['basketball', 'baseball', 'football', 'hockey', 'soccer', 'wrestling', 'ufc', 'boxing', 'golf', 'tennis', 'racing'];

/** { basketball: ['2025-topps-chrome', ...] } from the public sitemap. */
export function setsFromSitemap(xml) {
  const sets = Object.fromEntries(SPORTS.map((s) => [s, new Set()]));
  for (const [, sport, slug] of xml.matchAll(/<loc>https:\/\/www\.sportscardspro\.com\/console\/([a-z]+)-cards-([a-z0-9%&.'+-]+)(?:\?[^<]*)?<\/loc>/g)) sets[sport]?.add(slug);
  return Object.fromEntries(Object.entries(sets).map(([s, slugs]) => [s, [...slugs]]));
}

export const searchLink = (query) => `${SITE}/search-products?q=${encodeURIComponent(query)}&type=prices`;
export const sportLink = (sport) => `${SITE}/category/${sport}-cards`;

const title = (slug) => slug.split('-').map((w) => (/^(nba|nfl|mlb|nhl|ufc|wwe|usa|psa|sp|spx)$/.test(w) ? w.toUpperCase() : w.replace(/^./, (l) => l.toUpperCase()))).join(' ');

/**
 * Sets that fit the most words of a search. Words a set does not contain are taken
 * as the player, so "Cooper Flagg 2025 Topps" finds 2025 Topps sets and each one
 * links to Cooper Flagg in that set. Without a year a player could be matched to
 * sets from before their time, so then only a full match counts.
 */
export function findSets(sets, query, sport) {
  const asked = [...new Set(words(query))];
  if (!asked.length && !sport) return [];
  const hasYear = asked.some((w) => /^(19|20)\d\d$/.test(w));
  let best = hasYear ? 1 : asked.length;
  let found = [];
  const named = [];
  for (const [name, slugs] of Object.entries(sets)) {
    if (sport && name !== sport) continue;
    for (const slug of slugs) {
      const have = slug.split('-');
      const rest = asked.filter((w) => !have.includes(w));
      if (rest.some((w) => /^(19|20)\d\d$/.test(w))) continue;
      // A set named in full, such as "1986 Fleer", beats one that shares more words with the player.
      if (have.length > 1 && have.every((w) => asked.includes(w))) { named.push({ sport: name, slug, rest, extra: 0 }); continue; }
      const score = asked.length - rest.length;
      if (score < best) continue;
      if (score > best) { best = score; found = []; }
      found.push({ sport: name, slug, rest, extra: asked.length ? have.length : 0 });
    }
  }
  const year = (s) => Number(s.slug.match(/^\d{4}/)?.[0] ?? 0);
  return [...named, ...found]
    .sort((a, b) => a.extra - b.extra || year(b) - year(a) || a.slug.length - b.slug.length || a.slug.localeCompare(b.slug))
    .map(({ sport: s, slug, rest }) => ({
      name: title(slug),
      sport: s === 'ufc' ? 'UFC' : title(s),
      player: rest.join(' '),
      url: rest.length ? searchLink(`${rest.join(' ')} ${slug.replaceAll('-', ' ')}`) : `${SITE}/console/${s}-cards-${slug}`,
    }));
}
