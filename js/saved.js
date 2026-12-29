// Cards a visitor keeps, stored only in their own browser.

const KEY = 'card-engine-saved';
export const COLLECTION = 'Collection';
const FIRST_LISTS = ['Saved', COLLECTION, 'Want', 'Deck'];

const fresh = () => ({ version: 1, lists: [...FIRST_LISTS], items: [], sets: [] });
const text = (v, most = 200) => (typeof v === 'string' ? v.slice(0, most) : '');

/** Check data from storage or a backup file, keeping only what is understood. */
export function tidy(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.items)) return null;
  const lists = [...new Set([...FIRST_LISTS, ...(Array.isArray(data.lists) ? data.lists : [])].map((l) => text(l, 40).trim()).filter(Boolean))].slice(0, 40);
  const items = data.items.filter((i) => i && typeof i.key === 'string' && typeof i.name === 'string').slice(0, 20000).map((i) => ({
    key: text(i.key, 300), list: lists.includes(i.list) ? i.list : 'Saved', name: text(i.name), set: text(i.set), number: text(i.number, 40), game: text(String(i.game ?? ''), 20), gameName: text(i.gameName, 60),
    version: text(i.version, 80), grade: text(i.grade, 40), quantity: Math.min(9999, Math.max(1, Math.round(Number(i.quantity)) || 1)), note: text(i.note, 300), added: text(i.added, 30),
    productId: Number.isInteger(i.productId) ? i.productId : null, finish: text(i.finish, 60), sealed: i.sealed === true, find: text(i.find, 120),
    image: /^https:\/\/(tcgplayer-cdn\.tcgplayer\.com|cards\.scryfall\.io)\//.test(i.image ?? '') ? i.image : null, setId: text(i.setId, 60),
  }));
  const sets = (Array.isArray(data.sets) ? data.sets : []).filter((s) => s && typeof s.id === 'string').slice(0, 300).map((s) => ({ id: text(s.id, 80), name: text(s.name), game: text(s.game, 60), total: Number(s.total) || 0 }));
  return { version: 1, lists, items, sets };
}

let state = null;
const watchers = new Set();

export function load() {
  if (!state) {
    try { state = tidy(JSON.parse(localStorage.getItem(KEY))) ?? fresh(); } catch { state = fresh(); }
  }
  return state;
}

/** Returns false when the browser refuses, for example in private mode or when it is full. */
function store() {
  let kept = true;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { kept = false; }
  for (const f of watchers) f(state);
  return kept;
}
export const watch = (f) => { watchers.add(f); };

/** One key per card, the same wherever it is found. */
export const cardKey = (card) => (card.productId ? `p${card.productId}` : card.cardId ? `c${card.cardId}${card.parallel ? `|${card.parallel}` : ''}` : card.game === 'other' ? `t${card.family ?? card.key ?? card.name}|${card.variant ?? ''}` : `n${card.game}|${card.name}|${card.set}|${card.number}`);

export const findSaved = (key, list) => load().items.filter((i) => i.key === key && (!list || i.list === list));
export const isSaved = (card) => findSaved(cardKey(card)).length > 0;

export function save(card, { list = 'Saved', grade = '', quantity = 1, note = '', version = '' } = {}) {
  const key = cardKey(card);
  const old = load().items.find((i) => i.key === key && i.list === list && i.grade === grade);
  if (old) { old.quantity += quantity; return store(); }
  state.items.unshift({
    key, list, grade, quantity, note, version, name: card.name, set: card.set ?? '', number: String(card.number ?? ''), game: String(card.game), gameName: card.gameName ?? '',
    productId: card.productId ?? null, finish: card.prices?.length ? [...card.prices].sort((a, b) => b[1] - a[1])[0][0] : '', sealed: Boolean(card.sealed), added: new Date().toISOString(),
    // Sale photos belong to eBay sellers and prices to the price service, so sports cards keep neither.
    image: card.game === 'other' ? null : card.image ?? null, find: card.wanted ?? '', setId: card.setId ?? '',
  });
  return store();
}

export function remove(item) { load().items = state.items.filter((i) => i !== item); return store(); }
export function removeKey(key, list) { load().items = state.items.filter((i) => !(i.key === key && (!list || i.list === list))); return store(); }
export function change(item, values) { Object.assign(item, values); return store(); }

export function addList(name) {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!clean || load().lists.some((l) => l.toLowerCase() === clean.toLowerCase())) return null;
  state.lists.push(clean);
  store();
  return clean;
}
/** Delete a list the visitor made. Its cards move to Saved, so nothing is lost. */
export function dropList(name) {
  if (FIRST_LISTS.includes(name)) return false;
  load().lists = state.lists.filter((l) => l !== name);
  for (const i of state.items) if (i.list === name) i.list = 'Saved';
  return store();
}
export const canDrop = (name) => !FIRST_LISTS.includes(name);

export function followSet(set) { if (!load().sets.some((s) => s.id === set.id)) { state.sets.unshift(set); store(); } }
export function unfollowSet(id) { load().sets = state.sets.filter((s) => s.id !== id); store(); }

export const backup = () => JSON.stringify(load(), null, 1);
/** Add a backup to what is already here, without doubling cards. Returns how many were new. */
export function restore(json) {
  let data = null;
  try { data = tidy(JSON.parse(json)); } catch { /* not a backup */ }
  if (!data) return null;
  const mine = load();
  mine.lists = [...new Set([...mine.lists, ...data.lists])];
  const have = new Set(mine.items.map((i) => `${i.key}|${i.list}|${i.grade}`));
  const added = data.items.filter((i) => !have.has(`${i.key}|${i.list}|${i.grade}`));
  mine.items.push(...added);
  for (const s of data.sets) if (!mine.sets.some((x) => x.id === s.id)) mine.sets.push(s);
  store();
  return added.length;
}

/* The visitor's own photos of their cards, front and back, also only in their browser. */
let opening = null;
function photos() {
  opening ??= new Promise((done, fail) => {
    const ask = indexedDB.open('card-engine-photos', 1);
    ask.onupgradeneeded = () => ask.result.createObjectStore('photos');
    ask.onsuccess = () => done(ask.result);
    ask.onerror = () => fail(ask.error);
  });
  opening.catch(() => { opening = null; });
  return opening;
}
const use = async (mode, act) => {
  const db = await photos();
  return new Promise((done, fail) => {
    const ask = act(db.transaction('photos', mode).objectStore('photos'));
    ask.onsuccess = () => done(ask.result);
    ask.onerror = () => fail(ask.error);
  });
};
export const keepPhoto = (key, side, blob) => use('readwrite', (s) => s.put(blob, `${key}|${side}`));
export const getPhoto = (key, side) => use('readonly', (s) => s.get(`${key}|${side}`)).catch(() => null);
export const dropPhoto = (key, side) => use('readwrite', (s) => s.delete(`${key}|${side}`)).catch(() => null);
