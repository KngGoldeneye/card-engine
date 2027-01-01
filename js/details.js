// The window that opens for one card: prices, grades, versions, history and more.
import { bestPrice } from './search.js';
import { plainQuery } from './ebay.js';
import { atGrade, findGrades, forSale, gradeOrder, listingQuery, olderSales, salesReady } from './sales.js';
import { drawGraph, inRange, loadHistory, longDate, priceOn } from './history.js';
import { breakdown, versionName } from './facts.js';
import { alertsFor, suspiciouslyCheap } from './alerts.js';
import { cardInfo, helperReady, trouble } from './helper.js';
import { addList, cardKey, change, COLLECTION, dropPhoto, findSaved, getPhoto, isSaved, keepPhoto, load, remove, save } from './saved.js';
import { $, count, el, link, picture, say, usd } from './ui.js';

/** Set by the main page: how to start a search and how to open a set. */
export const go = { search: () => {}, set: () => {}, sets: () => {}, changed: () => {} };

export const liveLink = (q) => `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(plainQuery(q))}`;
export const soldLink = (q) => `${liveLink(q)}&LH_Sold=1&LH_Complete=1`;

/** Price graph with a finish menu, time ranges and a date lookup. */
async function showHistory(card, box) {
  const heading = el('h3', { textContent: 'Price history' });
  const note = el('p', { textContent: 'Loading past prices…' });
  box.replaceChildren(heading, note);
  let all;
  try {
    all = card.history ?? await loadHistory(card.productId);
  } catch {
    note.textContent = 'Could not load past prices. Close this card and open it again to retry.';
    return;
  }
  const finishes = Object.keys(all).filter((f) => all[f].length);
  if (!finishes.length) { note.textContent = 'No past prices are recorded for this card.'; return; }

  const finish = el('select', {}, ...finishes.map((f) => el('option', { value: f, textContent: f })));
  // Start with the finish whose price is on the card's sticker.
  finish.value = [...card.prices].sort((a, b) => b[1] - a[1]).map(([f]) => f).find((f) => all[f]) ?? finishes[0];
  const range = el('select', {}, ...[['0', 'All'], ['12', 'Last year'], ['3', 'Last 3 months']].map(([value, textContent]) => el('option', { value, textContent })));
  const date = el('input', { type: 'date' });
  const readout = el('p', { className: 'readout' });
  readout.setAttribute('aria-live', 'polite');
  const plot = el('div', { className: 'plot' });
  const say = (p, extra = '') => readout.replaceChildren(el('strong', { textContent: usd.format(p.price) }), ` on ${longDate(p.date)}${extra}`);

  const draw = () => {
    const points = inRange(all[finish.value], Number(range.value));
    const [first, last] = [points[0], points.at(-1)];
    date.min = all[finish.value][0].date;
    date.max = all[finish.value].at(-1).date;
    date.value = '';
    const change = last.price - first.price;
    say(last, points.length < 2 ? '' : change === 0 ? `, the same as ${longDate(first.date)}`
      : `, ${change > 0 ? 'up' : 'down'} ${usd.format(Math.abs(change))} (${Math.round((Math.abs(change) / first.price) * 100)}%) since ${longDate(first.date)}`);
    plot.replaceChildren(drawGraph(points, Math.max(280, plot.clientWidth), (p) => { date.value = p.date; say(p); }));
  };
  const lookUp = () => {
    if (!date.value) return;
    const p = priceOn(all[finish.value], date.value);
    if (!p) { readout.textContent = `No price is recorded before ${longDate(all[finish.value][0].date)}.`; return; }
    if (!inRange(all[finish.value], Number(range.value)).includes(p)) {
      const day = date.value;
      range.value = '0';
      draw();
      date.value = day;
    }
    plot.firstChild.show(p);
    say(p, p.date === date.value ? '' : `, the last price recorded before ${longDate(date.value)}`);
  };
  finish.addEventListener('change', draw);
  range.addEventListener('change', draw);
  date.addEventListener('change', lookUp);
  let older = null;
  if (card.found && !card.searched) {
    older = el('button', { type: 'button', className: 'older', textContent: 'Find older sales' });
    older.addEventListener('click', async () => {
      older.disabled = true;
      older.textContent = 'Searching…';
      const before = card.count;
      try {
        await olderSales(card);
        card.searched = true;
      } catch (error) {
        older.disabled = false;
        older.textContent = error.monthly ? 'Used up for this month' : 'Could not load older sales. Try again';
        return;
      }
      await showHistory(card, box);
      if (card.count === before) box.append(el('p', { className: 'note', textContent: 'No older sales were found.' }));
    });
  }
  box.replaceChildren(heading,
    el('div', { className: 'history-options' },
      finishes.length > 1 ? el('label', {}, 'Finish ', finish) : null,
      el('label', {}, 'Show ', range), el('label', {}, 'Price on date ', date)),
    readout, plot,
    el('p', { className: 'note', textContent: card.history ? `Finished auction sales found for this card: ${card.count.toLocaleString()}.`
      : 'TCGplayer market prices: monthly since February 2024, and weekly for the last 3 months.' }),
    ...(older ? [older] : []));
  draw();
}

/** What the card costs on eBay today. Loaded on request, to save the monthly searches. */
function showForSale(card, box) {
  const usual = bestPrice(card);
  const button = el('button', { type: 'button', className: 'older', textContent: 'Show eBay prices right now' });
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = 'Checking eBay…';
    let found;
    try {
      found = await forSale(card);
    } catch (error) {
      button.disabled = false;
      button.textContent = error.monthly ? 'Used up for this month' : error.limited ? 'Too many searches. Try again in a minute' : 'Could not reach eBay. Try again';
      return;
    }
    const { buy, groups, auctions, asOf } = found;
    const line = (l, text) => el('li', {},
      el(l.url ? 'a' : 'span', l.url ? { href: l.url, target: '_blank', rel: 'noopener', textContent: l.title } : { textContent: l.title }),
      el('span', { textContent: text }));
    box.replaceChildren(el('h3', { textContent: 'On eBay right now' }), ...(buy.length || auctions.length ? [
      ...(groups.length ? [el('table', {},
        el('thead', {}, el('tr', {}, ...['Buy It Now', 'Lowest', 'Typical'].map((t) => el('th', { scope: 'col', textContent: t })))),
        el('tbody', {}, ...groups.map((g) => el('tr', {}, el('th', { scope: 'row', textContent: `${g.label} (${g.count})` }),
          el('td', { textContent: usd.format(g.low) }), el('td', { textContent: usd.format(g.middle) })))))] : []),
      el('ul', { className: 'listings' },
        ...buy.slice(0, 5).map((l) => line(l, `${usd.format(l.price)}, Buy It Now${suspiciouslyCheap(l.price, usual) ? '. Far below the usual price: it may be a copy or a different version' : ''}`)),
        ...auctions.slice(0, 3).map((l) => line(l, `${usd.format(l.price)} bid so far${l.date ? `, ends ${longDate(l.date)}` : ''}`))),
      el('p', { className: 'note', textContent: `Checked ${new Date(asOf).toLocaleTimeString(undefined, { timeStyle: 'short' })}, by CardSight AI. These are asking prices before shipping, not sale prices.` }),
    ] : [el('p', { textContent: 'No matching listings found. The eBay links above may show more.' })]));
  });
  box.replaceChildren(button);
}

/**
 * Buttons that switch the open card between ungraded and graded. Sports sales
 * already hold their grades; for game cards they are looked up on request.
 */
function gradeBar(card, base) {
  if (base.sealed) return null;
  const bar = el('div', { className: 'grades' });
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Grade');
  const views = new Map(Object.keys(base.grades ?? {}).map((g) => [g, atGrade(base, g)]));
  if (!base.sales) views.set('Ungraded', base);
  const current = card.grade ?? 'Ungraded';
  const order = [...views.keys()].sort(gradeOrder);
  const extra = [];
  for (const [i, grade] of order.entries()) {
    const price = bestPrice(views.get(grade));
    const b = el('button', { type: 'button' }, el('span', { textContent: grade }), el('strong', { textContent: price === null ? 'No price' : usd.format(price) }),
      views.get(grade).count === 1 ? el('small', { textContent: '1 sale' }) : null);
    b.setAttribute('aria-pressed', String(grade === current));
    if (i >= 8 && order.length > 9 && order.indexOf(current) < 8) { b.hidden = true; extra.push(b); }
    b.addEventListener('click', () => {
      openCard(views.get(grade), base);
      $('detail-body').querySelector('.grades [aria-pressed="true"]')?.focus();
    });
    bar.append(b);
  }
  if (extra.length) {
    const all = el('button', { type: 'button', className: 'find', textContent: `More grades (${extra.length})` });
    all.addEventListener('click', () => { for (const b of extra) b.hidden = false; all.remove(); extra[0].focus(); });
    bar.append(all);
  }
  if (!base.sales && !base.grades && salesReady()) {
    const find = el('button', { type: 'button', className: 'find', textContent: 'Find graded prices' });
    find.addEventListener('click', async () => {
      find.disabled = true;
      find.textContent = 'Searching graded sales…';
      try {
        await findGrades(base);
      } catch (error) {
        find.disabled = false;
        find.textContent = error.monthly ? 'Used up for this month' : error.limited ? 'Too many searches. Try again in a minute' : 'Could not load graded sales. Try again';
        return;
      }
      if (!$('detail').open || !find.isConnected) { // closed, or another card was opened meanwhile
        find.disabled = false;
        return;
      }
      openCard(card, base);
    });
    bar.append(find);
  }
  if (!base.sales && base.grades && !Object.keys(base.grades).length) bar.append(el('p', { textContent: 'No graded sales found for this card.' }));
  return bar;
}


/** Jump between the versions of one card, such as its colours and print runs. */
function versionBar(card, base) {
  const all = base.siblings ?? card.siblings;
  if (!all || all.length < 2) return null;
  const box = el('section', { className: 'versions' }, el('h3', { textContent: `Versions (${all.length})` }));
  const bar = el('div', { className: 'grades', attrs: { role: 'group', 'aria-label': 'Version' } });
  const label = (v) => (v.set !== all[0].set && v.game !== 'other' ? `${versionName(v)}, ${v.set}` : versionName(v));
  const button = (v) => {
    const price = bestPrice(v);
    const same = v === base || (cardKey(v) === cardKey(base) && v.name === base.name && v.key === base.key);
    return el('button', { type: 'button', attrs: { 'aria-pressed': String(same) }, on: { click: () => {
      openCard({ ...v, siblings: all });
      $('detail-body').querySelector('.versions [aria-pressed="true"]')?.focus();
    } } }, el('span', { textContent: label(v) }), el('strong', { textContent: price === null ? 'No price' : usd.format(price) }));
  };
  bar.append(...all.slice(0, 8).map(button));
  if (all.length > 8) {
    const more = el('button', { type: 'button', className: 'find', textContent: `More versions (${all.length - 8})` });
    more.addEventListener('click', () => { more.remove(); bar.append(...all.slice(8).map(button)); });
    bar.append(more);
  }
  box.append(bar);
  return box;
}

/** Save to a list, with a grade, a quantity and lists of your own. */
function saveBox(card) {
  const box = el('section', { className: 'save' });
  const draw = () => {
    const key = cardKey(card);
    const mine = findSaved(key);
    const lists = el('select', { attrs: { 'aria-label': 'List' } }, ...load().lists.map((l) => el('option', { value: l, textContent: l })), el('option', { value: '+', textContent: 'New list…' }));
    lists.value = mine[0]?.list ?? 'Saved';
    const name = el('input', { type: 'text', maxLength: 40, placeholder: 'Name of the new list', hidden: true, attrs: { 'aria-label': 'Name of the new list' } });
    lists.addEventListener('change', () => { name.hidden = lists.value !== '+'; if (!name.hidden) name.focus(); });
    const add = el('button', { type: 'button', className: 'go', textContent: mine.length ? 'Add another' : 'Save' });
    add.addEventListener('click', () => {
      let list = lists.value;
      if (list === '+') {
        list = addList(name.value);
        if (!list) { say(name.value.trim() ? 'You already have a list with that name.' : 'Type a name for the new list.'); name.focus(); return; }
      }
      const kept = save(card, { list, grade: card.grade && card.grade !== 'Ungraded' ? card.grade : '', version: versionName(card) });
      say(kept ? `Added to ${list}.` : 'Your browser did not keep it. Private windows and full storage can cause that.');
      draw();
      go.changed();
    });
    const rows = mine.map((i) => {
      const amount = el('input', { type: 'number', min: 1, max: 9999, value: i.quantity, attrs: { 'aria-label': `How many in ${i.list}` } });
      amount.addEventListener('change', () => { change(i, { quantity: Math.min(9999, Math.max(1, Math.round(Number(amount.value)) || 1)) }); amount.value = i.quantity; go.changed(); });
      return el('li', {}, el('span', { textContent: `In ${i.list}${i.grade ? `, ${i.grade}` : ''}` }), amount,
        el('button', { type: 'button', className: 'plain-button', textContent: 'Remove', attrs: { 'aria-label': `Remove from ${i.list}` }, on: { click: () => { remove(i); say(`Removed from ${i.list}.`); draw(); go.changed(); } } }));
    });
    box.replaceChildren(el('div', { className: 'save-row' }, add, lists, name), rows.length ? el('ul', { className: 'save-list' }, ...rows) : '');
  };
  draw();
  return box;
}

/** The picture, with a button to turn it over when there is a back to show. */
function flipCard(card) {
  const frame = el('div', { className: 'flip' });
  const front = picture(card, card.large);
  frame.append(front);
  const buttons = el('div', { className: 'flip-buttons' });
  const key = cardKey(card);
  let side = 'front';
  let pictures = { front: card.large ?? null, back: card.back ?? null };
  const flip = el('button', { type: 'button', className: 'plain-button' });
  const show = () => {
    frame.firstChild.replaceWith(picture(card, pictures[side]));
    frame.firstChild.classList.add('turned');
    flip.textContent = side === 'front' ? 'Show the back' : 'Show the front';
    flip.hidden = !pictures.back;
  };
  flip.addEventListener('click', () => { side = side === 'front' ? 'back' : 'front'; show(); });
  const own = el('details', { className: 'own-photos' }, el('summary', { textContent: 'Your photos of this card' }));
  const picker = (which) => {
    const input = el('input', { type: 'file', accept: 'image/*' });
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return;
      try {
        const { shrink } = await import('./photo.js');
        await keepPhoto(key, which, await shrink(file, 1000));
        if (!isSaved(card)) save(card, { list: COLLECTION, version: versionName(card) });
        await useOwn();
        side = which;
        show();
        say(`Your ${which} photo is kept in this browser.`);
        go.changed();
      } catch { say('That photo could not be opened. Try a JPEG or PNG.'); }
    });
    return el('label', {}, `Add the ${which} `, input);
  };
  const clear = el('button', { type: 'button', className: 'plain-button', textContent: 'Delete my photos', hidden: true });
  clear.addEventListener('click', async () => { await dropPhoto(key, 'front'); await dropPhoto(key, 'back'); pictures = { front: card.large ?? null, back: card.back ?? null }; side = 'front'; show(); clear.hidden = true; say('Your photos of this card are deleted.'); });
  async function useOwn() {
    const [f, b] = await Promise.all([getPhoto(key, 'front'), getPhoto(key, 'back')]);
    if (f) pictures.front = URL.createObjectURL(f);
    if (b) pictures.back = URL.createObjectURL(b);
    clear.hidden = !f && !b;
    return Boolean(f || b);
  }
  own.append(el('p', { textContent: card.back ? 'Photos stay in this browser.' : 'Price sites only show the front. Add your own photo of the back to flip this card here. Photos stay in this browser.' }), picker('front'), picker('back'), clear);
  buttons.append(flip);
  frame.append(buttons, own);
  flip.hidden = !pictures.back;
  flip.textContent = 'Show the back';
  useOwn().then((any) => { if (any && frame.isConnected) show(); }).catch(() => {});
  return frame;
}

/** Sold prices side by side for every grade and condition. */
function breakdownTable(card, base) {
  const rows = breakdown(base.grades ? base : card);
  if (rows.length < 2) return null;
  const most = Math.max(...rows.map((r) => r.middle));
  const grade = rows.filter((r) => r.kind === 'grade').sort((a, b) => gradeOrder(a.label, b.label));
  // A famous card sells in dozens of grades, so start with the ones that sell most.
  const busiest = new Set([...grade].sort((a, b) => b.count - a.count).slice(0, 10));
  const ordered = grade.flatMap((r) => (r.label === 'Ungraded' ? [r, ...rows.filter((x) => x.kind === 'condition')] : [r]));
  return el('section', { className: 'wide-section' }, el('h3', { textContent: 'What people paid, by grade and condition' }),
    el('div', { className: 'scroll', attrs: { tabindex: '0', role: 'region', 'aria-label': 'Sold prices by grade' } }, el('table', { className: 'breakdown' },
      el('thead', {}, el('tr', {}, ...['Grade or condition', 'Typical', 'Range', 'Sales', 'Last sold'].map((t) => el('th', { textContent: t, attrs: { scope: 'col' } })))),
      el('tbody', {}, ...ordered.map((r) => el('tr', { className: r.kind, hidden: r.kind === 'grade' && r.label !== 'Ungraded' && !busiest.has(r) }, el('th', { textContent: r.label, attrs: { scope: 'row' } }),
        el('td', { className: 'bar', attrs: { style: `--share: ${Math.max(2, Math.round((r.middle / most) * 100))}%` } }, el('span', { textContent: usd.format(r.middle) })),
        el('td', { textContent: r.low === r.high ? usd.format(r.low) : `${usd.format(r.low)} to ${usd.format(r.high)}` }), el('td', { textContent: r.count.toLocaleString() }), el('td', { textContent: r.last ? longDate(r.last) : '' })))))),
    grade.length > 11 ? el('button', { type: 'button', className: 'plain-button', textContent: `Show all ${grade.length} grades`, on: { click: (e) => { for (const tr of e.currentTarget.parentNode.querySelectorAll('tr[hidden]')) tr.hidden = false; e.currentTarget.remove(); } } }) : null,
    el('p', { className: 'note', textContent: 'Finished auctions only. Conditions are what sellers wrote in the title, so treat them as a guide.' }));
}

/** Versions the maker lists and how many copies were graded. Loaded on request. */
function insight(card) {
  if (!helperReady || card.sealed) return null;
  const box = el('section', { className: 'wide-section' });
  const button = el('button', { type: 'button', className: 'plain-button', textContent: 'Show population and print runs' });
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = 'Looking it up…';
    let found;
    try {
      found = await cardInfo(card.cardId ? { id: card.cardId } : { q: card.wanted ?? listingQuery(card) });
    } catch (error) {
      button.disabled = false;
      button.textContent = 'Show population and print runs';
      box.append(el('p', { textContent: trouble(error), attrs: { role: 'status' } }));
      return;
    }
    if (!found.card) { box.replaceChildren(el('h3', { textContent: 'Population and print runs' }), el('p', { textContent: 'This card is not in the population records yet.' })); return; }
    box.replaceChildren(el('h3', { textContent: 'Population and print runs' }),
      found.guess ? el('p', { textContent: `Closest record: ${found.card.name}, ${found.card.set}${found.card.number ? ` #${found.card.number}` : ''}. Check that it is your card.` }) : '',
      ...population(found.population), ...printRuns(found.card), ...setLink(found.card));
  });
  box.append(button);
  return box;
}

function population(pop) {
  if (!pop?.total) {
    return [el('p', { textContent: 'The free records do not have counts for this card. That does not mean it is rare: look it up with the graders themselves.' }),
      el('ul', { className: 'chips links' }, ...[['PSA population report', 'https://www.psacard.com/pop'], ['BGS population report', 'https://www.beckett.com/grading/pop-report'], ['SGC population report', 'https://gosgc.com/pop-report'], ['CGC population report', 'https://www.cgccards.com/population-report/']].map(([t, u]) => el('li', {}, link(u, t))))];
  }
  const out = [];
  const rarity = pop.total < 25 ? 'Very few have been graded.' : pop.total < 250 ? 'Not many have been graded.' : pop.total < 5000 ? 'Plenty have been graded.' : 'This card is graded very often.';
  out.push(el('p', {}, el('strong', { textContent: count(pop.total, 'graded copy', 'graded copies') }), ` in all. ${rarity}`));
  for (const company of pop.base) {
    const most = Math.max(...company.grades.map((g) => g.count), 1);
    const rows = [...company.grades].sort((a, b) => Number(b.grade) - Number(a.grade));
    const top = rows[0];
    out.push(el('h4', { textContent: `${company.name}: ${company.total.toLocaleString()}` }),
      el('ul', { className: 'pop' }, ...rows.map((g) => el('li', {}, el('span', { textContent: g.grade }), el('i', { attrs: { style: `--share: ${Math.max(1, Math.round((g.count / most) * 100))}%` } }), el('span', { textContent: `${g.count.toLocaleString()} (${((g.count / company.total) * 100).toFixed(g.count / company.total < 0.01 ? 1 : 0)}%)` })))),
      top ? el('p', { className: 'note', textContent: `${count(top.count, 'copy', 'copies')} got ${company.name} ${top.grade}, the best grade recorded${company.asOf ? `, as of ${longDate(company.asOf)}` : ''}.` }) : '');
  }
  const versions = pop.versions.filter((v) => v.total).sort((a, b) => b.total - a.total);
  if (versions.length) out.push(el('details', {}, el('summary', { textContent: `Graded copies of ${count(versions.length, 'other version', 'other versions')}` }), el('ul', { className: 'plain-list' }, ...versions.slice(0, 40).map((v) => el('li', { textContent: `${v.name}: ${v.total.toLocaleString()}` })))));
  return out;
}

function printRuns(card) {
  if (!card.versions.length) return card.run ? [el('p', { textContent: `Only ${card.run.toLocaleString()} were printed.` })] : [];
  const sorted = [...card.versions].sort((a, b) => (a.run ?? 1e9) - (b.run ?? 1e9) || a.name.localeCompare(b.name));
  return [el('h4', { textContent: `${count(sorted.length, 'version', 'versions')} made` }),
    el('ul', { className: 'chips' }, ...sorted.map((v) => el('li', {}, el('button', { type: 'button', textContent: `${v.name}${v.run ? ` /${v.run}` : ''}`, attrs: { 'aria-label': `Search for ${v.name}${v.run ? `, ${v.run} made` : ''}` },
      on: { click: () => go.search(`${card.name} ${card.set.replace(/ Base Set$/, '')} ${v.name}`, 'other') } })))),
    el('p', { className: 'note', textContent: 'A number such as /99 means only 99 were made. Press a version to search for it.' })];
}
const setLink = (card) => (card.setId ? [el('button', { type: 'button', className: 'plain-button', textContent: `See the whole set: ${card.set}`, on: { click: () => go.set(`cs-${card.setId}`, card.set) } })] : []);

/** What to look out for with cards that are often reprinted or faked. */
function warnings(card) {
  const list = alertsFor(card);
  if (!list.length) return null;
  return el('section', { className: 'alerts' }, ...list.map((a) => el('details', { open: false }, el('summary', { textContent: a.title }), el('ul', {}, ...a.tips.map((t) => el('li', { textContent: t }))))),
    el('p', { className: 'note', textContent: 'General advice, not a check of any one copy.' }));
}

/** One-click ways to keep exploring from here. */
function related(card) {
  const f = card.facts ?? {};
  const list = [];
  const add = (text, query, game) => { if (!list.some(([t]) => t === text)) list.push([text, () => go.search(query, game)]); };
  if (card.game === 'other') {
    const who = f.player || card.playerName;
    if (who) { add(`${who} rookie cards`, `${who} rookie`, 'other'); add(`${who} autographs`, `${who} auto`, 'other'); add(`All ${who} cards`, who, 'other'); }
    if (f.team && f.year) add(`${f.year} ${f.team} cards`, `${f.year} ${f.team}`, 'other');
    if (card.setId) list.push(['Set checklist', () => go.set(`cs-${card.setId}`, card.set)]);
    else if (card.set) add('More from this set', card.set.replace(/ Base Set$/, ''), 'other');
  } else {
    const name = card.name.replace(/\s*[([].*$/, '').replace(/\s-\s+[\w/-]*\d[\w/-]*\s*$/, '').trim();
    const game = card.game === 'magic' ? 'magic' : String(card.game);
    if (!card.sealed) add(`Every ${name}`, name, game);
    if (card.setCode) list.push(['Set checklist', () => go.set(`mtg-${card.setCode}`, card.set)]);
    else if (card.set) list.push(['Set checklist', () => go.set(null, card.set, card.game)]);
    if (card.set && !card.sealed) list.push(['Boxes and packs from this set', () => go.search(card.set.replace(/^[\w&]{1,8}:\s*/, ''), game, 'sealed')]);
  }
  if (!list.length) return null;
  return el('section', { className: 'wide-section' }, el('h3', { textContent: 'Explore from here' }), el('ul', { className: 'chips' }, ...list.map(([text, act]) => el('li', {}, el('button', { type: 'button', textContent: text, on: { click: act } })))));
}

const GUIDE = [['Mint or near mint', 'Looks new. Sharp corners, clean surface.'], ['Excellent or lightly played', 'Slight wear on the corners or edges, seen up close.'], ['Played', 'Wear you notice right away: whitening, scuffs, rounded corners.'], ['Damaged', 'Creases, stains, tears or writing.'],
  ['Graded', 'A company such as PSA, BGS, SGC or CGC checked it, sealed it in a hard case and scored it from 1 to 10. A 10 can sell for many times the price of a 9.']];
const conditionGuide = () => el('details', { className: 'wide-section' }, el('summary', { textContent: 'What do conditions and grades mean?' }), el('dl', {}, ...GUIDE.flatMap(([t, d]) => [el('dt', { textContent: t }), el('dd', { textContent: d })])));

export function openCard(card, base = card) {
  const grade = card.grade && card.grade !== 'Ungraded' && !card.sealed ? card.grade : '';
  const ebayWords = `${card.name} ${card.set ?? ''} ${card.number ?? ''} ${grade}`;
  const market = salesReady() ? el('section', { className: 'market' }) : null;
  const past = card.productId || card.history ? el('section', { className: 'history' }) : null;
  const sales = card.sales?.length ? el('ul', { className: 'listings' }, ...card.sales.map((s) => el('li', {},
    s.url ? link(s.url, s.title) : el('span', { textContent: s.title }),
    el('span', { textContent: `${usd.format(s.price)}${s.date ? ` on ${longDate(s.date)}` : ''}` })))) : null;
  const rows = card.prices.map(([finish, value]) => el('tr', {}, el('th', { textContent: finish, attrs: { scope: 'row' } }), el('td', { textContent: usd.format(value) })));
  const f = card.facts ?? {};
  const facts = [f.year, f.team, f.league, ...(f.features ?? []).filter((x) => x !== 'Numbered' || !f.run), f.run ? `Print run ${f.run.toLocaleString()}` : ''].filter(Boolean);
  const condition = card.sealed ? '' : grade || (card.game === 'other' ? 'Ungraded' : 'Ungraded, usually near mint');
  const sections = [versionBar(card, base), breakdownTable(card, base), market, past, insight(card), warnings(card), related(card), card.sealed ? null : conditionGuide()];
  $('detail-body').replaceChildren(
    flipCard(card),
    el('div', {}, ...[
      el('h2', { textContent: card.name }),
      el('p', { textContent: [card.gameName, card.set].filter(Boolean).join(', ') }),
      el('p', { textContent: [card.number && `#${card.number}`, card.rarity].filter(Boolean).join(' ') }),
      facts.length ? el('ul', { className: 'facts' }, ...facts.map((t) => el('li', { textContent: t }))) : null,
      saveBox(card),
      condition ? el('p', { className: 'condition' }, 'Condition: ', el('strong', { textContent: condition })) : null,
      gradeBar(card, base),
      rows.length ? el('table', {}, el('tbody', {}, ...rows)) : el('p', { textContent: 'No market price yet.' }),
      ...(sales ? [el('h3', { textContent: 'Latest sales' }), sales] : []),
      card.url && el('p', {}, link(card.url, `View on ${card.source}`)),
      el('p', {}, link(liveLink(ebayWords), 'See live eBay listings')),
      el('p', {}, link(soldLink(ebayWords), 'See sold prices on eBay')),
      card.large && el('p', {}, link(`https://tineye.com/search?url=${encodeURIComponent(card.large)}`, 'Find this picture elsewhere with TinEye')),
    ].filter(Boolean)),
    ...sections.filter(Boolean),
  );
  if (!$('detail').open) { $('detail').showModal(); $('detail').scrollTop = 0; }
  if (market) showForSale(card, market);
  if (past) showHistory(card, past);
}
