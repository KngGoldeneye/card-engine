// "Scan a card": find out what a card is, check a whole binder page, or estimate
// a card's condition from photos.
import { search } from './sources.js';
import { bestPrice, words } from './search.js';
import { versionName } from './facts.js';
import { gradePhotos, helperReady, identify, matchPhoto, readPhoto, trouble, usage } from './helper.js';
import { CARD, centering, findBorders, findCard, sharpness, straighten, whitening, wholePhoto } from './measure.js';
import { cornerSheet, cornerTool, fromPixels, looksEmpty, openPhoto, pixels, pockets, toBlob, toCanvas, toText } from './photo.js';
import { COLLECTION, save } from './saved.js';
import { go, openCard } from './details.js';
import { $, count, el, link, picture, say, usd } from './ui.js';

const GAMES = { pokemon: '3', magic: 'magic', yugioh: '2', onepiece: '68', lorcana: '71', digimon: '63' };
const BRANDS = [[/pok[eé]mon|wizards|nintendo|creatures/i, '3'], [/magic|wizards of the coast/i, 'magic'], [/konami|yu-?gi/i, '2'], [/bandai|one piece/i, '68'], [/disney|ravensburger|lorcana/i, '71']];

const gameOf = (read) => GAMES[read.kind] ?? (read.kind === 'sports' ? 'other' : BRANDS.find(([t]) => t.test(`${read.brand} ${read.set}`))?.[1] ?? '');

const bareNumber = (n) => String(n ?? '').split('/')[0].replace(/^0+(?=\d)/, '').toLowerCase();
const wholeNumber = (n) => String(n ?? '').split('/').map((x) => x.replace(/^0+(?=\d)/, '').toLowerCase()).join('/');
/** Novelty and special copies share the picture of the ordinary card. */
const special = (c) => /[([]|miscellaneous|jumbo|metal|world championship/i.test(`${c.name} ${c.set}`);

/** Metal, jumbo and similar copies look the same in a photo but are not the card people usually hold. */
const novelty = (c) => /miscellaneous|jumbo|metal|oversized|world championship/i.test(`${c.name} ${c.set}`);

/** How well a card fits the words that were read, from 0 to 9. */
export function fitPoints(card, read) {
  const number = (read.number ?? '').replace(/\s/g, '');
  return (number && bareNumber(card.number) === bareNumber(number) ? 4 : 0) + (number.includes('/') && wholeNumber(card.number) === wholeNumber(number) ? 2 : 0)
    + (read.set && words(read.set).every((w) => words(card.set).includes(w)) ? 2 : 0) + (words(card.name).join(' ').startsWith(words(read.name).join(' ')) ? 1 : 0) + (special(card) && !read.version ? 0 : 1);
}

/**
 * Cards in our own list to compare the photo with. A number can be misread, so
 * other cards of the same name always come along for the pictures to decide.
 */
async function candidates(read, game, names) {
  const number = (read.number ?? '').replace(/\s/g, '');
  const pool = new Map();
  for (const q of [number && `${read.name} ${number}`, read.set && `${read.name} ${read.set}`, read.name].filter(Boolean)) {
    const { cards } = await search(q, game, names, 'cards');
    for (const c of cards) if (c.productId && !pool.has(c.productId)) pool.set(c.productId, c);
  }
  const ranked = [...pool.values()].map((card) => ({ card, points: fitPoints(card, read) })).sort((a, b) => b.points - a.points || (bestPrice(b.card) ?? 0) - (bestPrice(a.card) ?? 0));
  const sure = ranked.filter((x) => x.points >= 5).slice(0, 12);
  return [...sure, ...ranked.filter((x) => !sure.includes(x)).slice(0, 20 - sure.length)];
}

/**
 * How sure we are, from what is printed on the card and how alike the pictures
 * look. "High" needs both to agree: the best picture must also fit the number.
 */
export function confidence({ look, points }, others, odd = false) {
  if (odd) return 'Low'; // a photo cannot show that a card is metal or oversized
  if (look == null) return points >= 7 ? 'Medium' : 'Low';
  const rival = Math.max(0, ...others.map((o) => o.look ?? 0));
  if (points >= 6 && look > 0.75 && look >= rival + 0.02) return 'High';
  if ((points >= 5 && look > 0.7 && look >= rival - 0.03) || (look > 0.8 && look >= rival + 0.05)) return 'Medium';
  return 'Low';
}

const LEVEL = { High: '90% or more', Medium: 'about 75% to 90%', Low: 'under 75%' };
const sureness = (level) => el('span', { className: `sure ${level.toLowerCase()}`, textContent: `${level} confidence`, title: LEVEL[level] ?? '' });

/** Compare the photo with the pictures of likely cards from our own list. */
async function fromList(photo, read, game, names) {
  const list = await candidates(read, game, names);
  if (!list.length) return null;
  const looks = new Map(list.length > 1 ? (await matchPhoto(photo, list.map((x) => x.card.productId)).catch(() => ({ scores: [] }))).scores.map((x) => [x.id, x.score]) : []);
  // One point of agreement counts as much as pictures being two percent more alike.
  const ranked = list.map((x) => ({ ...x, look: looks.get(x.card.productId) ?? null })).map((x) => ({ ...x, worth: (x.look ?? 0.5) + x.points * 0.02 - (novelty(x.card) ? 0.12 : 0) })).sort((a, b) => b.worth - a.worth);
  return { kind: 'game', points: ranked[0].points, options: ranked.map((x) => ({ card: x.card, look: x.look })), sure: confidence(ranked[0], ranked.slice(1).filter((x) => novelty(ranked[0].card) || !novelty(x.card)), novelty(ranked[0].card)) };
}

/** Work out what one straightened card is. Uses a paid search only for sports and unread cards. */
async function recognise(canvas, names, { spend = true } = {}) {
  const photo = toText(canvas, 900);
  let read = null;
  let trouble1 = null;
  try { read = await readPhoto(photo); } catch (error) { trouble1 = error; }
  const slab = read?.grader ? { company: read.grader, grade: read.grade, cert: read.cert } : null;
  const game = read ? gameOf(read) : '';
  if (read?.name && game !== 'other') {
    // When the game was not clear, only a card whose number also fits will do.
    const found = await fromList(photo, read, game, names);
    if (found && (game || found.points >= 5)) return { read, slab, ...found };
  }
  if (!spend) return { read, slab, kind: 'none', options: [], sure: 'Low', error: trouble1 };
  const found = await identify(await toBlob(toCanvas(canvas, 1400)));
  const hit = found.cards.find((c) => c.card) ?? found.cards[0];
  const betterSlab = hit?.slab?.grade ? hit.slab : slab;
  // It also knows some game cards, but our own list has their prices and versions.
  if (hit?.card?.name && !hit.card.features.some((f) => /^(NBA|WNBA|NFL|MLB|NHL|MLS|UFC|WWE|NCAA)/.test(f)) && read?.kind !== 'sports') {
    const own = await fromList(photo, { name: hit.card.name, number: read?.number || '', set: read?.number ? '' : hit.card.set.replace(/^\d{4}\s*|\s*Checklist$/g, ''), brand: '' }, game, names);
    if (own && (game || own.sure !== 'Low' || (own.options[0].look ?? 0) > 0.7)) return { read, slab: betterSlab, ...own };
  }
  if (hit?.card) return { read, slab: betterSlab, kind: 'sports', options: [hit.card, ...hit.others].map((c) => ({ record: c })), versions: hit.card.versions, sure: hit.sure ?? 'Low' };
  // Nothing matched, but the words on the card can still be searched.
  return { read, slab: betterSlab, kind: 'words', options: [], sure: 'Low' };
}

const searchWordsFor = (read) => [read.name, read.year, read.brand, read.set, read.number && `#${read.number}`].filter(Boolean).join(' ').replace(/#/g, '');
const titleCase = (t) => t.toLowerCase().replace(/(^|[\s-])([a-z])/g, (all, gap, l) => gap + l.toUpperCase());
const recordSearch = (r, version = '') => `${r.name} ${r.set.replace(/ Base Set$/, '')} ${version}`.trim();

/** A sports record from a photo, shaped like a card so it can be saved. */
const recordCard = (r, parallel = '') => ({ game: 'other', gameName: 'Sports', name: r.name, set: r.set, number: r.number, cardId: r.id, setId: r.setId, parallel, prices: [], wanted: recordSearch(r, parallel) });

function slabLine(slab) {
  if (!slab?.grade) return null;
  const label = `${slab.company ?? 'Graded'} ${slab.grade}${slab.condition ? ` (${slab.condition})` : ''}`;
  const cert = (slab.cert ?? '').replace(/\D/g, '');
  const check = /psa/i.test(slab.company ?? '') && cert ? link(`https://www.psacard.com/cert/${cert}`, 'Check this certificate at PSA') : null;
  return el('div', { className: 'slab' }, el('p', {}, el('strong', { textContent: label }), cert ? `, certificate ${cert}` : ''),
    slab.subgrades ? el('p', { textContent: Object.entries(slab.subgrades).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(', ') }) : null, check ? el('p', {}, check) : null);
}

/** Show what a photo turned out to be, with the look-alikes to choose from. */
function resultView(result, crop) {
  const grade = result.slab?.grade ? `${result.slab.company ?? ''} ${result.slab.grade}`.trim() : '';
  const keep = (card, version) => { const kept = save(card, { list: COLLECTION, grade, version }); say(kept ? `Added to ${COLLECTION}.` : 'Your browser did not keep it.'); go.changed(); };
  const parts = [];
  const top = result.options[0];
  if (result.kind === 'game') {
    const { card, look } = top;
    parts.push(el('div', { className: 'match' }, crop, picture(card, card.image), el('div', {},
      sureness(result.sure), el('h2', { textContent: card.name }), el('p', { textContent: `${card.gameName}, ${card.set}${card.number ? ` #${card.number}` : ''}` }),
      el('p', { className: 'big-price', textContent: bestPrice(card) === null ? 'No price yet' : usd.format(bestPrice(card)) }),
      look === null ? null : el('p', { className: 'note', textContent: `The pictures are ${Math.round(look * 100)}% alike.` }), slabLine(result.slab),
      el('div', { className: 'row' }, el('button', { type: 'button', className: 'go', textContent: 'See prices', on: { click: () => openCard(card) } }), el('button', { type: 'button', className: 'plain-button', textContent: 'I have this card', on: { click: () => keep(card, versionName(card)) } })))));
    if (result.options.length > 1) {
      parts.push(el('h3', { textContent: result.sure === 'High' ? 'Not it? Choose another version' : 'These look close. Which one is yours?' }),
        el('ul', { className: 'pockets small' }, ...result.options.slice(1, 13).map(({ card: c, look: l }) => el('li', {}, el('button', { type: 'button', className: 'pocket', on: { click: () => openCard(c) } },
          el('span', { className: 'sleeve' }, picture(c, c.image)), el('strong', { textContent: c.name }), el('span', { className: 'meta', textContent: `${c.set}${c.number ? ` #${c.number}` : ''}` }), l === null ? null : el('span', { className: 'meta', textContent: `${Math.round(l * 100)}% alike` }))))));
    }
  } else if (result.kind === 'sports') {
    const r = top.record;
    parts.push(el('div', { className: 'match' }, crop, el('div', {},
      sureness(result.sure), el('h2', { textContent: r.name || 'Set found, but not the exact card' }), el('p', { textContent: `${r.set}${r.number ? ` #${r.number}` : ''}${r.run ? `, print run ${r.run}` : ''}` }), slabLine(result.slab),
      el('div', { className: 'row' }, el('button', { type: 'button', className: 'go', textContent: 'See prices', on: { click: () => go.search(recordSearch(r) || searchWordsFor(result.read ?? { name: r.set }), 'other') } }),
        r.id ? el('button', { type: 'button', className: 'plain-button', textContent: 'I have this card', on: { click: () => keep(recordCard(r), 'Base') } }) : null,
        r.setId ? el('button', { type: 'button', className: 'plain-button', textContent: 'See the set', on: { click: () => go.set(`cs-${r.setId}`, r.set) } }) : null))));
    if (result.versions?.length) {
      const likely = result.versions.filter((v) => v.sure);
      const list = likely.length ? likely : result.versions;
      parts.push(el('h3', { textContent: 'Shiny or coloured? Choose the version that matches yours' }), el('ul', { className: 'chips' }, ...list.slice(0, 24).map((v) => el('li', {}, el('button', { type: 'button', textContent: `${v.name}${v.run ? ` /${v.run}` : ''}${v.sure ? `, ${v.sure.toLowerCase()} confidence` : ''}`, on: { click: () => go.search(recordSearch(r, v.name), 'other') } })))));
    }
    const others = result.options.slice(1).filter((o) => o.record.name);
    if (others.length) parts.push(el('h3', { textContent: 'Or is it one of these?' }), el('ul', { className: 'chips' }, ...others.slice(0, 8).map(({ record: o }) => el('li', {}, el('button', { type: 'button', textContent: `${o.name}, ${o.set}${o.number ? ` #${o.number}` : ''}`, on: { click: () => go.search(recordSearch(o), 'other') } })))));
  } else {
    const text = result.read ? searchWordsFor(result.read) : '';
    const label = result.slab?.grade && result.read?.name; // a grader's label is as good as a match
    parts.push(el('div', { className: 'match' }, crop, el('div', {}, sureness(label ? 'High' : 'Low'), el('h2', { textContent: label ? titleCase(text) : text ? 'No exact match' : 'Could not recognise this card' }),
      el('p', { textContent: label ? 'Read from the grading label.' : text ? `The photo reads “${text}”.` : 'Try a sharper photo with the whole card in view and less glare.' }), slabLine(result.slab),
      text ? el('button', { type: 'button', className: 'go', textContent: label ? 'See prices' : 'Search for those words', on: { click: () => go.search(text, result.read.kind === 'sports' ? 'other' : '') } }) : null)));
  }
  if (result.read && (result.read.serial || result.read.autograph || result.read.rookie)) {
    parts.push(el('p', { className: 'note', textContent: `Also read from the photo: ${[result.read.serial && `print number ${result.read.serial}`, result.read.rookie && 'rookie card', result.read.autograph && 'autograph'].filter(Boolean).join(', ')}.` }));
  }
  return parts;
}

export function setupScan(names) {
  let mode = 'what';
  let front = null; // { canvas, tool }
  let back = null;
  let busy = 0;
  const out = $('scan-out');
  const stage = $('scan-stage');
  const working = (text) => out.replaceChildren(el('p', { className: 'working', textContent: text }));
  const failed = (error) => out.replaceChildren(el('p', { textContent: trouble(error) }));

  /** Load a photo and mark where the card is. */
  async function take(file, side) {
    const canvas = toCanvas(await openPhoto(file), 1600);
    const img = pixels(canvas);
    const shape = canvas.width / canvas.height;
    const page = mode === 'binder';
    // A picture already cropped to the card needs no searching.
    const cropped = !page && Math.abs(shape - 5 / 7) < 0.03;
    const corners = page || cropped ? null : findCard(img);
    const tool = cornerTool(canvas, corners ?? wholePhoto(img), side === 'back' ? 'Photo of the back' : 'Your photo');
    return { canvas, tool, found: Boolean(corners) || cropped || page };
  }

  function drawStage() {
    stage.replaceChildren();
    out.replaceChildren();
    if (!front) return;
    const help = mode === 'binder' ? 'Drag the dots to the corners of the binder page.' : front.found ? 'Check that the dots sit on the corners of the card. Drag them if not.' : 'I could not find the card’s edges. Drag the dots to its four corners.';
    const run = { what: ['Find this card', findOne], binder: ['Check each pocket', findPage], condition: ['Check the condition', checkCondition] }[mode];
    const button = el('button', { type: 'button', className: 'go', textContent: run[0], id: 'scan-run' });
    button.addEventListener('click', async () => {
      const mine = ++busy;
      button.disabled = true;
      try { await run[1](() => mine === busy); } catch (error) { if (mine === busy) failed(error); }
      button.disabled = false;
    });
    const extra = [];
    if (mode === 'binder') {
      extra.push(el('label', {}, 'Pockets ', el('select', { id: 'scan-grid' }, ...[['3x3', '9 (3 by 3)'], ['4x3', '12 (4 by 3)'], ['2x2', '4 (2 by 2)'], ['3x2', '6 (3 by 2)'], ['5x1', '5 in a row'], ['1x1', 'One photo of several cards']].map(([value, textContent]) => el('option', { value, textContent })))));
    }
    if (mode === 'condition') {
      extra.push(el('label', { className: 'file' }, back ? 'Change the back photo ' : 'Add a photo of the back ', el('input', { type: 'file', accept: 'image/*', id: 'scan-back', on: { change: async (e) => { try { back = await take(e.target.files[0], 'back'); drawStage(); } catch { say('That photo could not be opened.'); } } } })));
    }
    if (mode !== 'binder') extra.push(el('button', { type: 'button', className: 'plain-button', textContent: 'Use the whole photo', on: { click: () => front.tool.set(wholePhoto(front.canvas)) } }));
    stage.append(el('p', { textContent: help }), el('div', { className: 'photos' }, front.tool.node, back && mode === 'condition' ? back.tool.node : null), el('div', { className: 'row' }, button, ...extra));
    const cost = { what: 'Reading the photo is free. Sports cards also use one of the site’s monthly searches.', binder: 'Each sports card uses one of the site’s monthly searches. Game cards are free.', condition: 'The AI check is free, with a daily limit for the whole site.' }[mode];
    stage.append(el('p', { className: 'note', textContent: cost }));
  }

  const flat = (side, w, h) => fromPixels(straighten(pixels(side.canvas), side.tool.corners(), w, h));

  async function findOne(current) {
    working('Reading your card…');
    const card = flat(front, 700, 980);
    const result = await recognise(card, names);
    if (current()) out.replaceChildren(...resultView(result, toCanvas(card, 420)));
  }

  async function findPage(current) {
    const [columns, rows] = $('scan-grid').value.split('x').map(Number);
    if (columns === 1) {
      // Several cards in one picture: one search, but it can miss some.
      working('Looking for cards in your photo…');
      const found = await identify(await toBlob(toCanvas(front.canvas, 1600)));
      if (!current()) return;
      const known = found.cards.filter((c) => c.card || c.slab?.grade);
      out.replaceChildren(el('p', { textContent: `Found ${count(found.seen, 'card', 'cards')} and recognised ${known.length}.${known.length < found.seen ? ' For the rest, photograph them closer or choose the number of pockets.' : ''}` }),
        ...known.map((c) => el('section', { className: 'found' }, ...resultView({ kind: c.card ? 'sports' : 'none', options: c.card ? [c.card, ...c.others].map((record) => ({ record })) : [], versions: c.card?.versions, slab: c.slab, sure: c.sure ?? 'Low', read: null }, null))));
      return;
    }
    const page = flat(front, columns * 420, rows * 588);
    const cuts = pockets(page, columns, rows);
    const full = cuts.filter((c) => !looksEmpty(c));
    const status = el('p', { attrs: { role: 'status' } });
    const boxes = full.map((c, i) => el('section', { className: 'found' }, el('p', { className: 'working', textContent: `Card ${i + 1}: waiting…` }), toCanvas(c, 220)));
    out.replaceChildren(status, ...boxes);
    let [done, known] = [0, 0];
    const tell = () => { status.textContent = `${done} of ${full.length} checked, ${known} recognised.${cuts.length > full.length ? ` ${count(cuts.length - full.length, 'pocket looks', 'pockets look')} empty.` : ''}`; };
    tell();
    const queue = full.map((c, i) => [c, i]);
    let stop = null;
    await Promise.all(Array.from({ length: 2 }, async () => {
      for (let next; (next = queue.shift()) && !stop && current();) {
        const [cut, i] = next;
        boxes[i].firstChild.textContent = `Card ${i + 1}: reading…`;
        try {
          const result = await recognise(cut, names);
          if (!current()) return;
          if (result.options.length) known += 1;
          boxes[i].replaceChildren(...resultView(result, toCanvas(cut, 260)));
        } catch (error) {
          if (error.limited) stop = error;
          boxes[i].firstChild.textContent = `Card ${i + 1}: ${trouble(error)}`;
        }
        done += 1;
        tell();
      }
    }));
  }

  /** Lines that can be moved when the measured border is wrong. */
  function centeringView(card, borders, changed) {
    const { width: w, height: h } = CARD;
    const start = { left: borders.left ?? 25, right: borders.right ?? 25, top: borders.top ?? 28, bottom: borders.bottom ?? 28 };
    const now = { ...start };
    const text = el('p', { className: 'centering-text', attrs: { role: 'status' } });
    const lines = el('div', { className: 'lines' });
    const draw = () => {
      const c = centering(now);
      const say2 = (big, name) => `${name} ${big}/${100 - big}`;
      text.textContent = `Centering: ${say2(c.across, 'left to right')}, ${say2(c.down, 'top to bottom')}. That allows up to a ${c.cap}.`;
      lines.style.cssText = `--l:${(now.left / w) * 100}%;--r:${(now.right / w) * 100}%;--t:${(now.top / h) * 100}%;--b:${(now.bottom / h) * 100}%`;
      changed(c);
    };
    const sliders = Object.keys(now).map((side) => el('label', {}, `${side[0].toUpperCase()}${side.slice(1)} border `, el('input', { type: 'range', min: 2, max: 120, step: 1, value: now[side], on: { input: (e) => { now[side] = Number(e.target.value); draw(); } } })));
    draw();
    return el('div', { className: 'centering' }, el('div', { className: 'centering-card' }, card, lines), el('div', {}, text, el('details', {}, el('summary', { textContent: 'Move the lines' }), ...sliders)));
  }

  async function checkCondition(current) {
    working('Measuring your card…');
    const sides = [['front', front], ...(back ? [['back', back]] : [])].map(([name, side]) => {
      const img = straighten(pixels(side.canvas), side.tool.corners());
      return { name, canvas: fromPixels(img), borders: findBorders(img), wear: whitening(img), sharp: sharpness(img) };
    });
    const [main] = sides;
    const clear = Object.values(main.borders).every(Boolean);
    let center = clear ? centering(main.borders) : null;
    const percent = (n) => `${Math.round(n * 100)}%`;
    const wearText = (s) => {
      if (s.wear.pale) return `${s.name}: the border is white or pale, so whitening cannot be measured here. Check the corners by eye.`;
      const spots = [...Object.entries(s.wear.corners).map(([k, v]) => [`${k} corner`, v]), ...Object.entries(s.wear.edges).map(([k, v]) => [`${k} edge`, v])].filter(([, v]) => v >= 0.02).sort((a, b) => b[1] - a[1]);
      return spots.length ? `${s.name}: whitening on the ${spots.slice(0, 4).map(([k, v]) => `${k} (${percent(v)})`).join(', ')}.` : `${s.name}: no whitening found on the corners or edges.`;
    };
    const measured = [center ? `centering left to right ${center.across}/${100 - center.across}, top to bottom ${center.down}/${100 - center.down}` : '',
      ...sides.map((s) => (s.wear.pale ? '' : `${s.name} corners up to ${percent(s.wear.worst.corners)} white, edges up to ${percent(s.wear.worst.edges)} white`))].filter(Boolean).join(', ');
    const dark = sides.filter((s) => !s.wear.pale);
    const wear = { ...(dark.length ? { corners: Math.max(...dark.map((s) => s.wear.worst.corners)), edges: Math.max(...dark.map((s) => s.wear.worst.edges)) } : {}), ...(center ? { centering: center.cap } : {}) };
    const grade = el('section', { className: 'ai-grade' }, el('p', { className: 'working', textContent: 'The AI is looking at your card…' }));
    out.replaceChildren(grade,
      el('section', {}, el('h2', { textContent: 'Centering' }), clear ? null : el('p', { textContent: 'No clear border was found, which is normal for full-art cards. You can set the lines by hand.' }), centeringView(main.canvas, main.borders, (c) => { center = c; })),
      el('section', {}, el('h2', { textContent: 'Corners and edges' }), ...sides.map((s) => el('p', { textContent: wearText(s).replace(/^./, (l) => l.toUpperCase()) })), el('div', { className: 'corner-sheets' }, ...sides.map((s) => cornerSheet(s.canvas)))));
    const blurry = main.sharp < 6;
    try {
      const answer = await gradePhotos({
        photos: [...sides.map((s) => toText(s.canvas, 1000)), ...sides.map((s) => cornerSheet(s.canvas).toDataURL('image/jpeg', 0.85))],
        views: [...sides.map((s) => s.name), ...sides.map((s) => `${s.name} corners`)], measured, wear,
      });
      if (!current()) return;
      if (!answer.card) { grade.replaceChildren(el('h2', { textContent: 'That does not look like a card' }), el('p', { textContent: 'Move the dots to the corners of the card and try again.' })); return; }
      const range = answer.low === answer.high ? `Most likely about ${answer.low}` : `Most likely between ${answer.low} and ${answer.high}`;
      grade.replaceChildren(
        el('div', { className: 'grade-head' }, el('strong', { className: 'grade-number', textContent: String(answer.estimate) }), el('div', {}, el('h2', { textContent: 'AI estimate' }), el('p', { textContent: `${range}. ${{ high: 'The photo shows the card well.', medium: 'Some details are hard to see.', low: 'The photo hides a lot, so this is a rough guess.' }[answer.sure]}` }))),
        el('ul', { className: 'parts' }, ...Object.entries(answer.parts).map(([k, v]) => el('li', {}, el('span', { textContent: k.replace(/^./, (l) => l.toUpperCase()) }), el('strong', { textContent: String(v.score) }), el('span', { textContent: v.note })))),
        answer.problems.length ? el('p', { textContent: `Seen on the card: ${answer.problems.join(', ')}.` }) : null,
        blurry || answer.photo === 'poor' ? el('p', { textContent: `A better photo would help. ${answer.photoNote || 'Use bright, even light and hold the camera straight above the card.'}` }) : null,
        back ? null : el('p', { textContent: 'Add a photo of the back for a better estimate. Damage there counts too.' }),
        el('p', { className: 'note', textContent: 'This is a computer’s guess from a photo, not an official grade. It can miss scratches, trimming and fakes. Only a grading company can grade a card, so do not buy or sell based on this alone.' }));
    } catch (error) {
      if (current()) grade.replaceChildren(el('h2', { textContent: 'The AI estimate is missing' }), el('p', { textContent: `${trouble(error)} The measurements below still count.` }));
    }
  }

  for (const input of document.querySelectorAll('input[name="scan-mode"]')) input.addEventListener('change', () => { mode = input.value; busy += 1; back = null; if (front) front = { ...front, tool: cornerTool(front.canvas, mode === 'binder' ? wholePhoto(front.canvas) : findCard(pixels(front.canvas)) ?? wholePhoto(front.canvas), 'Your photo') }; drawStage(); });
  const start = async (file) => {
    if (!file) return;
    busy += 1;
    out.replaceChildren(el('p', { className: 'working', textContent: 'Opening your photo…' }));
    try { front = await take(file, 'front'); back = null; drawStage(); stage.scrollIntoView({ block: 'nearest' }); } catch { front = null; stage.replaceChildren(); out.replaceChildren(el('p', { textContent: 'That photo could not be opened. Try a JPEG or PNG.' })); }
  };
  for (const id of ['scan-file', 'scan-camera']) $(id).addEventListener('change', (e) => { start(e.target.files[0]); e.target.value = ''; });
  const drop = $('scan-drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); start([...e.dataTransfer.files].find((f) => f.type.startsWith('image/'))); });
  document.addEventListener('paste', (e) => { if (!$('page-scan').hidden) start([...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'))); });
  if (!helperReady) $('page-scan').prepend(el('p', { textContent: 'Photo tools need the Cloudflare helper.' }));
  // Shown once, so everyone can see how much of the shared allowance is left.
  let told = false;
  return () => {
    if (told || !helperReady) return;
    told = true;
    usage().then(({ used, limit = 750 }) => { if (Number.isFinite(used)) $('scan-usage').textContent = `Searches used this month: ${used.toLocaleString()} of ${limit.toLocaleString()}.`; }).catch(() => { told = false; });
  };
}
