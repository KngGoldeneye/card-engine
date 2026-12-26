// Works out which sport a card belongs to; the sales data does not say.
import { words } from './search.js';

// Team names used by more than one sport (Giants, Rangers, Kings...) are left out.
export const CLUES = {
  basketball: 'basketball nba wnba ncaab hoops lakers celtics bulls knicks nets sixers 76ers raptors bucks pacers pistons cavaliers cavs heat magic hawks hornets wizards mavericks mavs rockets spurs grizzlies pelicans nuggets timberwolves thunder blazers jazz warriors clippers suns',
  baseball: 'baseball mlb yankees mets dodgers cubs phillies braves astros orioles guardians brewers padres rockies marlins diamondbacks mariners angels athletics twins royals pirates nationals rays',
  football: 'football nfl cowboys patriots packers steelers chiefs broncos raiders chargers seahawks 49ers rams bears vikings saints buccaneers falcons eagles commanders redskins bengals browns ravens bills dolphins colts titans jaguars texans',
  hockey: 'hockey nhl ahl chl whl ohl sharks bruins canadiens leafs maple penguins capitals flyers islanders devils sabres senators redwings blackhawks avalanche oilers flames canucks predators hurricanes lightning kraken opc',
  soccer: 'soccer fifa uefa mls futbol epl laliga bundesliga barcelona psg liverpool arsenal chelsea juventus',
  wrestling: 'wrestling wwe wwf wcw aew nxt wrestlemania',
  ufc: 'ufc mma octagon',
  boxing: 'boxing boxer',
  golf: 'golf pga liv',
  tennis: 'tennis atp wta wimbledon',
  racing: 'racing nascar formula indycar motorsport',
};
const SPORT_OF = new Map(Object.entries(CLUES).flatMap(([sport, list]) => list.split(' ').map((w) => [w, sport])));

// Game cards sell in the same places, and their titles use words like Lightning and Magic.
const GAME_WORDS = [['Pokémon', /pok[eé]mon|pikachu|charizard|\b(?:wotc|vmax|vstar)\b/i], ['Yu-Gi-Oh!', /yu-?gi-?oh/i], ['Magic', /\bmtg\b|magic:? the gathering/i],
  ['One Piece', /one piece/i], ['Lorcana', /lorcana/i], ['Digimon', /digimon/i], ['Dragon Ball', /dragon ?ball/i]];
const gameIn = (text) => GAME_WORDS.find(([, test]) => test.test(text))?.[0] ?? '';

/** Most common entry, with its share of the total. */
function leader(sports) {
  const counts = new Map();
  for (const s of sports) counts.set(s, (counts.get(s) ?? 0) + 1);
  const [top] = [...counts].sort((a, b) => b[1] - a[1]);
  return top ? { sport: top[0], share: top[1] / sports.length } : null;
}

/** The sport named by the words, ignoring words that are part of the search itself. */
export function sportFromWords(text, asked = []) {
  const found = words(text).filter((w) => SPORT_OF.has(w) && !asked.includes(w)).map((w) => SPORT_OF.get(w));
  // The sport's own name settles it; otherwise the clues must agree.
  const named = words(text).find((w) => w in CLUES);
  if (named) return named;
  return new Set(found).size === 1 ? found[0] : '';
}

/** The only sport with a set of this name, if there is just one. */
function sportFromSet(set, index) {
  // Only winter sports date their sets by season, as in 1986-87.
  const season = /^\d{4}-\d\d\b/.test(set);
  const parts = words(set.replace(/^(\d{4})-\d\d\b/, '$1').replace(/ Base Set$/, ''));
  for (let n = parts.length; n >= 2; n -= 1) {
    const sports = [...(index.get(parts.slice(0, n).join('-')) ?? [])]
      .filter((s) => !season || ['basketball', 'hockey', 'soccer'].includes(s));
    if (sports.length) return sports.length === 1 ? sports[0] : '';
  }
  return '';
}

/** Add card.sport to each card. An empty string means it could not be told. */
export function addSports(cards, query, sets = {}) {
  const index = new Map();
  for (const [sport, slugs] of Object.entries(sets)) {
    for (const slug of slugs) index.set(slug, (index.get(slug) ?? new Set()).add(sport));
  }
  const asked = words(query);
  for (const card of cards) {
    card.otherGame = gameIn([query, card.set, ...(card.allSales ?? card.found).map((s) => s.title)].join(' '));
    if (card.otherGame) { card.sport = ''; continue; }
    const clues = (card.allSales ?? card.found).map((s) => sportFromWords(s.title, asked)).filter(Boolean);
    card.sport = leader(clues)?.sport || (card.set && sportFromSet(card.set, index)) || '';
  }
  // Cards of one set share a sport.
  const bySet = new Map();
  for (const c of cards) if (c.set && c.sport) bySet.set(c.set, [...(bySet.get(c.set) ?? []), c.sport]);
  for (const card of cards) {
    const most = !card.sport && leader(bySet.get(card.set) ?? []);
    if (most && most.share >= 0.9) card.sport = most.sport;
  }
  // Most searches are for one player, so unclear cards follow when the rest agree.
  const told = cards.map((c) => c.sport).filter(Boolean);
  const main = leader(told);
  if (main && main.share >= 0.98 && told.length >= cards.length / 4) for (const card of cards) if (!card.otherGame) card.sport ||= main.sport;
  // Graded sales of Pokémon and other games turn up here too, so name the sport only when known.
  for (const card of cards) card.gameName = card.sport ? (card.sport === 'ufc' ? 'UFC' : card.sport.replace(/^./, (l) => l.toUpperCase())) : card.otherGame || 'Past sales';
  return cards;
}
