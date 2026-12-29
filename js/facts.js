// Facts read from a card: league, team, player, year, print run and special
// features, plus grouping the versions of one card together.
import { bestPrice, words } from './search.js';

const TEAMS = {
  NBA: ['basketball', 'hawks celtics nets hornets bulls cavaliers mavericks nuggets pistons warriors rockets pacers clippers lakers grizzlies heat bucks timberwolves pelicans knicks thunder magic 76ers sixers suns blazers kings spurs raptors jazz wizards'],
  WNBA: ['basketball', 'dream sky sun wings fever aces sparks lynx liberty mercury storm mystics valkyries'],
  NFL: ['football', 'cardinals falcons ravens bills panthers bears bengals browns cowboys broncos lions packers texans colts jaguars chiefs raiders chargers rams dolphins vikings patriots saints giants jets eagles steelers 49ers seahawks buccaneers titans commanders redskins'],
  MLB: ['baseball', 'diamondbacks braves orioles red-sox white-sox cubs reds guardians indians rockies tigers astros royals angels dodgers marlins brewers twins mets yankees athletics phillies pirates padres giants mariners cardinals rays rangers blue-jays nationals expos'],
  NHL: ['hockey', 'ducks coyotes bruins sabres flames hurricanes blackhawks avalanche blue-jackets stars red-wings oilers panthers kings wild canadiens predators devils islanders rangers senators flyers penguins sharks kraken blues lightning maple-leafs canucks golden-knights capitals jets nordiques whalers'],
};
const TEAM_LIST = Object.entries(TEAMS).flatMap(([league, [sport, list]]) => list.split(' ').map((t) => ({ league, sport, words: t.split('-'), name: t.split('-').map((w) => w.replace(/^./, (l) => l.toUpperCase())).join(' ') })));
const LEAGUES = [['WNBA', /\bwnba\b/i], ['NBA', /\bnba\b/i], ['NFL', /\bnfl\b/i], ['MLB', /\bmlb\b/i], ['NHL', /\bnhl\b/i], ['PWHL', /\bpwhl\b/i], ['World Cup', /\bworld cup\b/i],
  ['Champions League', /\b(champions league|ucc|uefa)\b/i], ['Premier League', /\b(premier league|epl)\b/i], ['La Liga', /\bla ?liga\b/i], ['MLS', /\bmls\b/i], ['UFC', /\bufc\b/i],
  ['WWE', /\bwwe|wwf\b/i], ['AEW', /\baew\b/i], ['Formula 1', /\b(formula (1|one)|f1)\b/i], ['NASCAR', /\bnascar\b/i], ['College', /\b(ncaa|college|university|draft picks)\b/i]];
export const FEATURES = ['Rookie card', 'Autograph', 'Numbered', 'One of one', 'Patch or relic', 'Short print', 'First edition', 'Promo', 'Alternate art'];

const FEATURE_TESTS = [
  ['Rookie card', /\b(rc|rookies?|young guns|1st bowman|future watch)\b/i],
  ['Autograph', /\b(auto|autos|autographs?|autographed|signed|signatures?)\b/i],
  ['Patch or relic', /\b(patch|relic|jersey|memorabilia|swatch|game[- ]used)\b/i],
  ['Short print', /\b(ssp|sp|short print|case hit)\b(?! authentic)/i],
  ['First edition', /\b(1st|first) ed(ition)?\b|\bshadowless\b/i],
  ['Promo', /\bpromos?\b/i],
  ['Alternate art', /\b(alternate|alternative|alt|full|special) (art|illustration)|\bmanga\b|\benchanted\b/i],
];

/** The print run in a title: "23/99" and "/99" are 99. Seasons such as 2024/25 and card numbers are not. */
export function printRun(title) {
  const text = title.replace(/\b(19|20)\d\d\s?\/\s?\d\d(\d\d)?\b/g, ' ').replace(/\b(psa|bgs|sgc|cgc)\s*\d+(\.5)?\s*\/\s*\d+/gi, ' ');
  const m = text.match(/(?:^|[\s#(])(?:(\d{1,4})|x{1,4})?\s?\/\s?(\d{1,5})\b/i);
  if (!m) return null;
  const [copy, run] = [m[1] ? Number(m[1]) : null, Number(m[2])];
  return run < 1 || run > 25000 || (copy !== null && copy > run) ? null : run;
}

const CONDITIONS = [['Near mint or better', /\b(nm[- ]?mt|nm\+?|near[- ]mint|nrmt|mint|gem)\b/i], ['Excellent', /\b(ex[- ]?mt|ex\+?|excellent|lp|lightly played|light play)\b/i],
  ['Played', /\b(mp|hp|vg|good|played|moderately|heavily)\b/i], ['Damaged', /\b(dmg|damaged|creased?|poor|torn|stain(ed)?|crease)\b/i]];

/** The condition a seller wrote. The worst one named wins, because titles say "NM with crease". */
export const conditionIn = (title) => CONDITIONS.filter(([, test]) => test.test(title)).at(-1)?.[0] ?? 'Not stated';

/** More than two in five sellers mention it, so one keen title does not decide. */
const mostSay = (titles, test) => titles.filter((t) => test.test(t)).length > titles.length * 0.4;

/** One listing that mentions a number must not turn the whole card into a numbered one. */
function commonRun(titles) {
  const by = new Map();
  for (const t of titles) { const r = printRun(t); if (r) by.set(r, (by.get(r) ?? 0) + 1); }
  const [top] = [...by].sort((a, b) => b[1] - a[1]);
  return top && top[1] > titles.length * 0.4 ? top[0] : null;
}

export function addFacts(cards) {
  // Names the service is sure of also label its unplaced listings.
  const players = [...new Set(cards.filter((c) => c.cardId).map((c) => c.playerName))].filter(Boolean).map((name) => ({ name, words: words(name) }));
  for (const card of cards) {
    const titles = card.allSales ? card.allSales.map((s) => s.title) : [`${card.name} ${card.set ?? ''} ${card.rarity ?? ''}`];
    const known = `${card.name} ${card.set ?? ''}`;
    const all = `${known} ${titles.slice(0, 12).join(' ')}`;
    const has = words(all);
    const sports = card.game === 'other';
    const says = (t, x) => t.words.every((w) => words(x.replace(/all[- ]?stars?/gi, ' ')).includes(w));
    const team = sports && card.sport ? TEAM_LIST.filter((t) => t.sport === card.sport && t.words.every((w) => has.includes(w)))
      .map((t) => [t, titles.filter((x) => says(t, x)).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1])[0]?.[0] : null;
    const run = card.run ?? (sports ? commonRun(titles) : null);
    const features = card.sealed ? [] : FEATURE_TESTS.filter(([, test]) => test.test(known) || mostSay(titles, test)).map(([name]) => name);
    if (run) features.push('Numbered');
    if (run === 1) features.push('One of one');
    card.facts = {
      league: sports ? LEAGUES.find(([, test]) => mostSay(titles, test) || test.test(card.set ?? ''))?.[0] ?? team?.league ?? '' : '',
      team: team?.name ?? '',
      player: sports && !card.sealed ? card.playerName || players.find((p) => p.words.every((w) => has.includes(w)))?.name || '' : '',
      year: (card.set?.match(/\b(19|20)\d\d\b/) ?? titles[0].match(/\b(19|20)\d\d\b/))?.[0] ?? '',
      run, features,
    };
  }
  // A player's other cards settle the league when a title leaves it out.
  const leagues = new Map();
  for (const { facts: f } of cards) if (f.player && f.league && f.league !== 'College') { const m = leagues.get(f.player) ?? new Map(); m.set(f.league, (m.get(f.league) ?? 0) + 1); leagues.set(f.player, m); }
  for (const { facts: f } of cards) if (f.player && !f.league) f.league = [...(leagues.get(f.player) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  return cards;
}

export function factsFit(card, { league, team, player, from, to, features = [] }) {
  const f = card.facts;
  if (!f) return true;
  return (!league || f.league === league) && (!team || f.team === team) && (!player || f.player === player)
    && (!from || (f.year && Number(f.year) >= Number(from))) && (!to || (f.year && Number(f.year) <= Number(to)))
    && features.every((x) => f.features.includes(x));
}

const bracketed = (name) => [...name.matchAll(/[([]([^)\]]*)[)\]]/g)].map((m) => m[1]).filter((t) => !/^\d+$/.test(t));
const plain = (name) => name.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s-\s+[\w/-]*\d[\w/-]*\s*$/, '').trim();

/** What this version is called beside its siblings, such as "Gold /10" or "Alternate Art". */
export function versionName(card) {
  const run = card.facts?.run;
  if (card.game === 'other') {
    // A listing the price service could not place is not a different version.
    const label = card.parallel || card.variant || (run ? 'Numbered' : card.cardId || !card.family ? 'Base' : 'Base, other listings');
    return `${label.replace(/\b[a-z]/g, (l) => l.toUpperCase())}${run && !/\/\s?\d/.test(label) ? ` /${run}` : ''}`;
  }
  return bracketed(card.name).join(', ') || 'Regular';
}

/**
 * Put the versions of one card under the main card. Each group is led by its
 * plainest version, and only holds cards that passed the filters.
 */
export function groupVersions(cards) {
  const groups = new Map();
  for (const card of cards) {
    const key = card.sealed ? null
      : card.game === 'other' ? card.family
        : card.game === 'magic' ? `magic|${card.name}|${card.set}`
          : card.number ? `${card.game}|${card.number}|${plain(card.name).toLowerCase()}` : null;
    const at = key ?? card;
    if (!groups.has(at)) groups.set(at, []);
    groups.get(at).push(card);
  }
  const plainness = (c) => (c.game === 'other' ? (c.parallel || c.variant || c.facts?.run ? 1 : 0) : bracketed(c.name).length);
  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0];
    const sorted = [...group].sort((a, b) => plainness(a) - plainness(b) || Number(Boolean(b.cardId)) - Number(Boolean(a.cardId)) || (b.allSales?.length ?? 0) - (a.allSales?.length ?? 0) || (bestPrice(b) ?? 0) - (bestPrice(a) ?? 0));
    return { ...sorted[0], siblings: sorted };
  });
}

/** Sold prices split by grade, and ungraded sales split by the condition sellers wrote. */
export function breakdown(card) {
  const rows = [];
  const add = (label, sales, kind) => {
    const prices = sales.map((s) => s.price).sort((a, b) => a - b);
    if (!prices.length) return;
    const m = prices.length >> 1;
    rows.push({ label, kind, count: prices.length, low: prices[0], high: prices.at(-1), middle: prices.length % 2 ? prices[m] : (prices[m - 1] + prices[m]) / 2, last: sales.map((s) => s.date).filter(Boolean).sort().at(-1) ?? null });
  };
  for (const [grade, info] of Object.entries(card.grades ?? {})) {
    if (grade !== 'Ungraded') { add(grade, info.found, 'grade'); continue; }
    add('Ungraded', info.found, 'grade');
    const by = new Map();
    for (const s of info.found) by.set(conditionIn(s.title), [...(by.get(conditionIn(s.title)) ?? []), s]);
    if (by.size > 1) for (const name of [...CONDITIONS.map(([n]) => n), 'Not stated']) if (by.has(name)) add(name, by.get(name), 'condition');
  }
  return rows;
}
