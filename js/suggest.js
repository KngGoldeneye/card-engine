// Nicknames, print-run searches and suggestions while typing.
import { distance, normalize, words } from './search.js';

const NICKNAMES = {
  steph: 'Stephen Curry', 'chef curry': 'Stephen Curry', 'king james': 'LeBron James', lbj: 'LeBron James', bron: 'LeBron James', mj: 'Michael Jordan', 'air jordan': 'Michael Jordan',
  wemby: 'Victor Wembanyama', giannis: 'Giannis Antetokounmpo', 'greek freak': 'Giannis Antetokounmpo', kd: 'Kevin Durant', cp3: 'Chris Paul', 'black mamba': 'Kobe Bryant', kobe: 'Kobe Bryant',
  luka: 'Luka Doncic', joker: 'Nikola Jokic', shaq: "Shaquille O'Neal", 'dr j': 'Julius Erving', ant: 'Anthony Edwards', sga: 'Shai Gilgeous-Alexander', dame: 'Damian Lillard',
  mahomes: 'Patrick Mahomes', tb12: 'Tom Brady', gronk: 'Rob Gronkowski', 'primetime': 'Deion Sanders', cmc: 'Christian McCaffrey', 'megatron nfl': 'Calvin Johnson',
  griffey: 'Ken Griffey Jr', 'the kid': 'Ken Griffey Jr', 'babe': 'Babe Ruth', shotime: 'Shohei Ohtani', ohtani: 'Shohei Ohtani', 'big papi': 'David Ortiz', arod: 'Alex Rodriguez', jrod: 'Julio Rodriguez',
  'the great one': 'Wayne Gretzky', mcjesus: 'Connor McDavid', 'sid the kid': 'Sidney Crosby', ovi: 'Alex Ovechkin', cr7: 'Cristiano Ronaldo', 'leo messi': 'Lionel Messi',
  'the rock': 'Dwayne Johnson', zard: 'Charizard', pika: 'Pikachu', bewd: 'Blue-Eyes White Dragon', redmd: 'Red-Eyes Darkness Metal Dragon', bolt: 'Lightning Bolt', jtms: 'Jace, the Mind Sculptor', goyf: 'Tarmogoyf',
};

export const PLAYERS = `Michael Jordan|LeBron James|Kobe Bryant|Stephen Curry|Victor Wembanyama|Cooper Flagg|Luka Doncic|Giannis Antetokounmpo|Nikola Jokic|Kevin Durant|Anthony Edwards|Shai Gilgeous-Alexander|Magic Johnson|Larry Bird|Shaquille O'Neal|Caitlin Clark|Angel Reese|Paige Bueckers|Jayson Tatum|Ja Morant|Zion Williamson|Tim Duncan|Allen Iverson|Dirk Nowitzki|Kareem Abdul-Jabbar|Bill Russell|Wilt Chamberlain|Julius Erving
Tom Brady|Patrick Mahomes|Josh Allen|Joe Burrow|Justin Herbert|Lamar Jackson|Caleb Williams|Jayden Daniels|C.J. Stroud|Peyton Manning|Joe Montana|Jerry Rice|Walter Payton|Barry Sanders|Bo Jackson|Justin Jefferson|Ja'Marr Chase|Travis Kelce|Saquon Barkley|Aaron Rodgers|Dan Marino|John Elway|Emmitt Smith|Deion Sanders|Travis Hunter|Shedeur Sanders|Cam Ward
Shohei Ohtani|Mike Trout|Ken Griffey Jr|Derek Jeter|Aaron Judge|Mickey Mantle|Babe Ruth|Hank Aaron|Jackie Robinson|Roberto Clemente|Willie Mays|Nolan Ryan|Cal Ripken Jr|Ronald Acuna Jr|Juan Soto|Bobby Witt Jr|Paul Skenes|Elly De La Cruz|Gunnar Henderson|Julio Rodriguez|Mookie Betts|Ichiro Suzuki|Frank Thomas|Rickey Henderson|Roki Sasaki|Yoshinobu Yamamoto|Ty Cobb|Honus Wagner|Sandy Koufax
Wayne Gretzky|Connor McDavid|Macklin Celebrini|Connor Bedard|Sidney Crosby|Alex Ovechkin|Mario Lemieux|Bobby Orr|Gordie Howe|Auston Matthews|Nathan MacKinnon|Cale Makar|Matvei Michkov|Patrick Roy|Martin Brodeur|Jaromir Jagr|Leon Draisaitl|Jack Hughes|Quinn Hughes|Ivan Demidov
Lionel Messi|Cristiano Ronaldo|Kylian Mbappe|Erling Haaland|Lamine Yamal|Jude Bellingham|Pele|Diego Maradona|Neymar|Vinicius Junior|Christian Pulisic|Ronaldinho|Zinedine Zidane
Conor McGregor|Jon Jones|Khabib Nurmagomedov|Alex Pereira|Hulk Hogan|John Cena|Roman Reigns|Dwayne Johnson|Stone Cold Steve Austin|Muhammad Ali|Mike Tyson|Tiger Woods|Serena Williams|Roger Federer|Rafael Nadal|Lewis Hamilton|Max Verstappen`.split(/[|\n]/);

/** Replace a nickname at the start of a search: "steph rookie" becomes "Stephen Curry rookie". */
export function expandNickname(query) {
  const typed = words(query);
  for (let n = Math.min(3, typed.length); n >= 1; n -= 1) {
    const full = NICKNAMES[typed.slice(0, n).join(' ')];
    if (!full) continue;
    const name = words(full);
    // "Ohtani Shohei", "Steph Curry" and "Charizard" must not gain words they already have.
    const rest = query.trim().split(/\s+/).slice(n).filter((w) => !name.includes(words(w)[0]));
    return [full, ...rest].join(' ');
  }
  return query;
}

/** Pull a print run out of a search: "Celebrini /99" or "Curry 1/1". */
export function runInQuery(query) {
  const m = query.match(/(?:^|\s)(1\s?\/\s?1|one of one|\/\s?(\d{1,5}))(?=\s|$)/i);
  if (!m) return { text: query, run: null };
  return { text: query.replace(m[0], ' ').replace(/\s+/g, ' ').trim(), run: m[2] ? Number(m[2]) : 1 };
}

/** Rank names for what has been typed so far: starts first, then any word, then near misses. */
export function rank(typed, names, most = 8) {
  const q = normalize(typed).trim();
  if (q.length < 2) return [];
  const qs = words(q);
  const scored = [];
  for (const [i, name] of names.entries()) {
    const n = normalize(name);
    const has = words(name);
    let score = null;
    if (n.startsWith(q)) score = 0;
    else if (qs.every((w) => has.some((h) => h.startsWith(w)))) score = 1;
    else if (q.length >= 4 && qs.every((w) => has.some((h) => h.startsWith(w) || (w.length > 3 && distance(w, h.slice(0, w.length + 1)) <= 1)))) score = 2;
    if (score !== null) scored.push([score, i, name]);
  }
  const seen = new Set();
  return scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , name]) => name).filter((n) => !seen.has(normalize(n)) && seen.add(normalize(n))).slice(0, most);
}

const loaded = new Map();
async function names(prefix) {
  if (!loaded.has(prefix)) {
    const ask = fetch(`data/names/${prefix}.json`).then((r) => (r.ok ? r.json() : []));
    ask.catch(() => loaded.delete(prefix));
    loaded.set(prefix, ask);
  }
  return loaded.get(prefix);
}

/** Suggestions for the search box. Uses only the site's own lists, never a paid search. */
export async function suggestions(typed) {
  const parts = words(typed);
  if (!parts.length || parts[0].length < 2) return [];
  const nick = expandNickname(typed);
  const players = rank(typed, PLAYERS, 4);
  const cards = await names(parts[0].slice(0, 2)).catch(() => []);
  return [...new Set([...(nick !== typed ? [nick] : []), ...players, ...rank(typed, cards, 8)])].slice(0, 8);
}
