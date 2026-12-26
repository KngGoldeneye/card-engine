// Boxes, packs and other sealed products: telling what kind one is.
import { words } from './search.js';

// Checked in order, so "Booster Box Case" is a case and "Booster Pack" is a pack.
const TYPES = [
  ['Case', /\bcase\b/],
  ['Elite trainer box', /\belite trainer box|\betb\b/],
  ['Booster box', /\bbooster box|\bbooster display|\bhobby box|\bhobby display|\bdraft box|\bplay box/],
  ['Blister', /\bblister\b/],
  ['Tin', /\btins?\b/],
  ['Deck', /\bdecks?\b/],
  ['Bundle', /\bbundles?\b/],
  ['Pack', /\bpacks?\b|\bbooster\b/],
  ['Box', /\bbox(es)?\b|\bdisplay\b|\bchest\b/],
  ['Collection', /\bcollections?\b|\bkits?\b|\bset\b|\bgift\b|\btrove\b/],
];
const NOT_CARDS = /\b(sleeves?|playmats?|play mat|binder|portfolio|deck box|dice|die|pins?|coins?|plush|figures?|toploaders?|album|counters?|code card|guide|book|poster|t-shirt|miniatures?|empty|art cards?|puzzle)\b/;

/** 'Booster box', 'Pack'... or '' for something that is not a sealed card product. */
export function sealedType(name) {
  const text = name.toLowerCase();
  const type = TYPES.find(([, test]) => test.test(text))?.[0] ?? '';
  // A collection box may include a pin or a figure, but a lone pin is no box.
  return NOT_CARDS.test(text) && !/\b(collection|trainer|booster|gift)\b/.test(text) ? '' : type;
}

/** Sports sellers' words for unopened boxes and packs. */
export const isSealedSale = (title) => /\b(sealed|unopened)\b|\b(hobby|blaster|mega|retail|jumbo|booster|fat|cello|value|hanger|wax|rack|gravity)\s+(box|pack|case)(es|s)?\b/i.test(title);

const NOISE = new Set(['factory', 'sealed', 'unopened', 'new', 'brand', 'free', 'shipping', 'ship', 'fast', 'the', 'a', 'of', 'with', 'in', 'hand', 'nib', 'authentic', 'and', 'presell', 'rc', 'cards', 'card', 'trading']);
/** The words that name a sealed product, so different wording can still match. */
export const sealedKey = (title) => [...new Set(words(title.replace(/\b((?:19|20)\d\d)[-/]\d\d\b/g, '$1')).filter((w) => !NOISE.has(w)))].sort().join(' ');

/**
 * The type of a catalogue row, or '' for a single card. Some games give their
 * boxes a rarity, usually "None", so the missing card number is what counts.
 */
export function rowType(name, number, rarity) {
  if (number || rarity === 'Code Card') return '';
  if (!rarity) return sealedType(name);
  // "Bruin (Box Topper)" is a card: ignore notes in brackets.
  const bare = name.replace(/\s*[([][^)\]]*[)\]]/g, '');
  if (rarity === 'None' || /\b(booster|prerelease|promo|starter|theme|trainer)\s+(pack|box|display|deck|kit|bundle|case)\b/i.test(bare)) return sealedType(bare);
  return '';
}
