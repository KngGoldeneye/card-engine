// What the AI is asked about photos, and how its answers are checked.

const text = { type: 'string' };
const part = { type: 'object', properties: { score: { type: 'number' }, note: text }, required: ['score', 'note'] };

export const readSchema = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['sports', 'pokemon', 'magic', 'yugioh', 'onepiece', 'lorcana', 'digimon', 'other_game', 'not_a_card'] },
    name: text, number: text, set: text, year: text, brand: text, team: text, serial: text, version: text,
    rookie: { type: 'boolean' }, autograph: { type: 'boolean' },
    grader: text, grade: text, cert: text,
  },
  required: ['kind', 'name', 'number', 'set', 'year', 'serial', 'grader', 'grade', 'cert'],
};

export const readPrompt = `Read this photo of a trading card. Copy only what is printed on it and leave a field as "" when you cannot read it. Never guess.
kind: which game it is, or "sports" for athletes. A card with HP and attacks is "pokemon", one with a mana cost is "magic", one with ATK and DEF is "yugioh". Use "not_a_card" only when there is no card at all.
name: the player or character. number: the card number, such as 4/102, OP05-119 or 57. On Pokémon cards it is the small number with a slash in a bottom corner, such as 4/102. Ignore "LV. 76 #6" and HP, which are not the card number. set: the set name if printed.
year: from the copyright line or label. brand: such as Topps or Panini. serial: a stamped print number such as 23/99, not the card number.
version: a printed or clearly visible special version such as Refractor, Silver or Holo.
If the card is in a graded case, read its label: grader (PSA, BGS, CGC, SGC), grade (such as 10) and cert (the certificate number).`;

export const conditionSchema = {
  type: 'object',
  properties: {
    is_card: { type: 'boolean' },
    photo: { type: 'string', enum: ['good', 'usable', 'poor'] },
    photo_note: text,
    corners: part, edges: part, surface: part, centering: part,
    problems: { type: 'array', items: text },
    sure: { type: 'string', enum: ['high', 'medium', 'low'] },
  },
  required: ['is_card', 'photo', 'photo_note', 'corners', 'edges', 'surface', 'centering', 'problems', 'sure'],
};

const VIEWS = { front: 'the front', back: 'the back', 'front corners': 'the four front corners, enlarged', 'back corners': 'the four back corners, enlarged' };

export function conditionPrompt(views, measured) {
  const list = (Array.isArray(views) ? views : ['front']).map((v) => VIEWS[v]).filter(Boolean);
  const facts = typeof measured === 'string' && /^[\w/ .,%:()-]{3,400}$/.test(measured) ? `\nMeasured from the pixels, so trust these over your impression: ${measured}` : '';
  return `You are checking a trading card's condition. The pictures show, in order: ${list.join('; ') || 'the front'}.
Score corners, edges, surface and centering from 1 to 10, the way card graders do: 10 is flawless, 9 has one tiny flaw, 8 light wear, 7 visible wear, 5 clear wear, 3 heavy wear, 1 badly damaged.
Look at every corner close-up in turn. White or rounded tips, where the printed colour is missing, are wear: one white tip means 7 or lower, all four mean 4 or lower. A line right across the card is a crease: surface 4 or lower.
For each score write one short note naming what you can see and where, such as "white tip on the lower left corner".
Do not mistake glare, a sleeve, a case or blur for damage. When you cannot see fine detail, use 9 at most and say so.
photo: "poor" if blur, glare or size hides the edges or corners. problems: creases, stains, scratches, whitening, bends or print lines you can really see, or an empty list. sure: how sure you are.${facts}`;
}

const clean = (v, most = 80) => (typeof v === 'string' ? v.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, most) : '');
const blank = (v) => (/^(n\/?a|none|null|unknown|not visible|not readable|-)$/i.test(v) ? '' : v);

export function tidyRead(a) {
  const out = {};
  for (const k of ['kind', 'name', 'number', 'set', 'year', 'brand', 'team', 'serial', 'version', 'grader', 'grade', 'cert']) out[k] = blank(clean(a[k] == null ? '' : String(a[k])));
  if (!/^\d{4}$/.test(out.year)) out.year = out.year.match(/\b(19|20)\d\d\b/)?.[0] ?? '';
  if (!/^\d+\s*\/\s*\d+$/.test(out.serial)) out.serial = '';
  if (out.serial.replace(/\s/g, '') === out.number.replace(/\s/g, '')) out.serial = '';
  if (!/\d/.test(out.grade)) out.grade = '';
  if (!/^\d{5,12}$/.test(out.cert.replace(/\D/g, ''))) out.cert = '';
  out.rookie = a.rookie === true;
  out.autograph = a.autograph === true;
  return out;
}

const score = (n) => Math.min(10, Math.max(1, Math.round(Number(n) * 2) / 2));

/** The best score that measured whitening allows, from the share of a corner or edge that lost its colour. */
export const wearCap = (share) => (share >= 0.3 ? 3 : share >= 0.18 ? 4 : share >= 0.1 ? 5 : share >= 0.05 ? 7 : share >= 0.02 ? 8 : 10);

/**
 * Turn the four scores into an estimated grade and a range that admits doubt.
 * The AI can overlook wear, so what the pixels show sets an upper limit.
 */
export function tidyCondition(a, wear, views) {
  if (a.is_card === false) return { card: false };
  const parts = {};
  for (const k of ['centering', 'corners', 'edges', 'surface']) {
    const n = Number(a[k]?.score);
    if (!Number.isFinite(n)) throw new Error('The AI left out a score');
    parts[k] = { score: score(n), note: clean(a[k]?.note, 160) };
  }
  for (const k of ['corners', 'edges', 'centering']) {
    const cap = k === 'centering' ? Number(wear?.centering) : typeof wear?.[k] === 'number' ? wearCap(wear[k]) : NaN;
    if (cap >= 1 && parts[k].score > cap) parts[k] = { score: score(cap), note: k === 'centering' ? 'Limited by the measured centering' : `Limited by whitening measured on the ${k}`, measured: true };
  }
  const all = Object.values(parts).map((p) => p.score);
  const lowest = Math.min(...all);
  const average = all.reduce((x, y) => x + y, 0) / all.length;
  // Graders are held back by the worst part, so it counts most.
  // No photo proves a gem mint 10, and an unseen back could hide anything.
  const ceiling = Array.isArray(views) && views.includes('back') ? 9.5 : 9;
  const estimate = score(Math.min(average, lowest + 1, ceiling));
  const photo = ['good', 'usable', 'poor'].includes(a.photo) ? a.photo : 'usable';
  const sure = ['high', 'medium', 'low'].includes(a.sure) ? a.sure : 'low';
  const spread = photo === 'poor' || sure === 'low' ? 2 : photo === 'good' && sure === 'high' ? 0.5 : 1;
  return {
    card: true, parts, estimate, low: score(estimate - spread), high: score(estimate + Math.min(spread, 1)), photo, sure,
    photoNote: clean(a.photo_note, 160),
    problems: (Array.isArray(a.problems) ? a.problems : []).map((p) => clean(p, 120)).filter((p) => p && !/^(none|no )|blur|low[- ]res|resolution|glare|unclear/i.test(p)).slice(0, 8),
  };
}

/** Cosine similarity of two vectors: 1 means the pictures look the same. */
export function similarity(a, b) {
  let [dot, x, y] = [0, 0, 0];
  for (let i = 0; i < a.length; i += 1) { dot += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; }
  return x && y ? dot / Math.sqrt(x * y) : 0;
}
