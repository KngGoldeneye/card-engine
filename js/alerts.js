// Well-known reprints and commonly faked cards, with what to look for. These are
// general collector knowledge, not a check of any one copy.

const RULES = [
  { games: ['Pokémon'], test: (c) => /^base set/i.test(c.set) && /charizard|blastoise|venusaur/i.test(c.name),
    title: 'Reprinted in 2021, and often faked',
    tips: ['The Celebrations reprint has the same art and number, but a small 25th anniversary Pikachu stamp.', 'Metal and “gold” copies are novelties.', 'Fakes often have a washed-out back, wrong fonts, or shine all over the card instead of only the picture.'] },
  { games: ['Pokémon'], test: (c) => /shadowless|1st edition/i.test(`${c.set} ${c.name} ${finishes(c)}`),
    title: '1st Edition stamps are often faked',
    tips: ['The stamp should be crisp black, under the picture on the left.', 'Fake stamps can look too thick, or be added to an ordinary card.', 'For an expensive copy, buy one graded by PSA, BGS or CGC and check its certificate number.'] },
  { games: ['Magic'], test: (c) => /black lotus|mox |ancestral recall|time walk|timetwister|underground sea|volcanic island|tundra|bayou|badlands|savannah|scrubland|taiga|plateau|tropical island/i.test(c.name),
    title: 'Often faked, and has look-alike official versions',
    tips: ['Collectors’ Edition cards have square corners and a gold-bordered back, and are worth far less.', '30th Anniversary Edition cards have a different back too.', 'Real cards show a blue core layer against a bright light. Compare with a cheap card from the same set.'] },
  { games: ['Yu-Gi-Oh!'], test: (c) => /blue-eyes white dragon|dark magician|red-eyes|exodia/i.test(c.name),
    title: 'Reprinted many times',
    tips: ['Check the set code, such as LOB-001. Later reprints have other codes.', 'Real cards have a small foil square in the lower right corner. A missing or blurry one is a warning sign.', '25th Anniversary reprints look like the originals but are marked as such.'] },
  { games: ['One Piece', 'Lorcana', 'Pokémon'], test: (c) => /manga|enchanted|iconic|serial|illustrat(or|ion)|van gogh|grey felt hat/i.test(`${c.name} ${c.rarity ?? ''}`) && (price(c) ?? 0) > 100,
    title: 'Valuable new cards are often faked',
    tips: ['Fakes often feel smooth where the real card has fine texture.', 'Compare the font and holo pattern with clear photos of a real copy.'] },
  { sports: true, test: (c, t) => /jordan/i.test(t) && /1986/.test(t) && /fleer/i.test(t),
    title: 'One of the most faked cards',
    tips: ['On real copies the printing dots are fine and even, and the “Fleer Premier” logo is sharp under a magnifier.', 'Trimmed copies are common, so measure the size: 2.5 by 3.5 inches.', 'Fleer reprinted it later, for example in its 1996 Decade of Excellence set.', 'Only buy an ungraded copy from someone you trust.'] },
  { sports: true, test: (c, t) => /gretzky/i.test(t) && /1979/.test(t), title: 'Often faked and reprinted',
    tips: ['Real O-Pee-Chee copies often have rough-cut edges. Perfectly smooth edges deserve a closer look.', 'Topps and O-Pee-Chee are different cards with very different prices. Check the back.'] },
  { sports: true, test: (c, t) => /mantle/i.test(t) && /1952/.test(t), title: 'Reprinted many times',
    tips: ['Topps itself reprinted this card, for example in 1983 and 1996. Most reprints say so on the back or are a smaller, modern size.', 'The 1952 original is larger than modern cards: about 2⅝ by 3¾ inches.'] },
  { sports: true, test: (c, t) => /\bbrady\b/i.test(t) && /2000/.test(t), title: 'Autographs are often faked',
    tips: ['Match a signed 2000 Contenders card with a certified, graded copy.', 'Reprints of his rookie cards are sold as novelties.'] },
  { sports: true, test: (c, t) => /lebron/i.test(t) && /2003/.test(t), title: 'Rookie cards are often faked',
    tips: ['A real 2003-04 Topps Chrome card says “Refractor” on the back only when it is one.', 'Check the certificate number of graded copies on the grader’s own site.'] },
  { sports: true, test: (c) => (c.facts?.features ?? []).includes('Autograph'), title: 'Check the autograph',
    tips: ['Look for wording on the back saying the maker guarantees the signature.', 'Stickers and “facsimile” signatures printed on the card are not hand-signed.'] },
];

const finishes = (c) => (c.prices ?? []).map(([f]) => f).join(' ');
const price = (c) => c.prices?.reduce((most, [, p]) => Math.max(most, p), 0);

/** Alerts for a card: at most two, most specific first. */
export function alertsFor(card) {
  if (card.sealed) {
    return (price(card) ?? 0) > 200 ? [{ title: 'Check that the seal is original', tips: ['Resealed boxes are a known scam. Look for loose, bubbled or unevenly folded plastic wrap.', 'Buy expensive boxes from a shop or a seller with a long history.'] }] : [];
  }
  const text = `${card.name} ${card.set ?? ''} ${(card.sales ?? []).slice(0, 3).map((s) => s.title).join(' ')}`;
  return RULES.filter((r) => (r.sports ? card.game === 'other' : r.games.includes(card.gameName)) && r.test(card, text)).slice(0, 2).map(({ title, tips }) => ({ title, tips }));
}

/** A listing far below the usual price is more often a copy than a bargain. */
export const suspiciouslyCheap = (asked, usual) => Boolean(usual && usual >= 50 && asked < usual * 0.35);
