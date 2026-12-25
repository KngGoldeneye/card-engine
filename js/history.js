// Past market prices: which dates are kept, looking one up, and the graph.

export const SHARD = 500; // product ids per data/history file
const START = '2024-02-08'; // first day in TCGCSV's archive
const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

/** The first of every month, every week for the last quarter, and the latest day. */
export function historyDates(latest) {
  const end = Date.parse(latest);
  const dates = new Set([START, latest]);
  for (let y = 2024, m = 2; ; m += 1) {
    const first = Date.UTC(y, m, 1);
    if (first > end) break;
    dates.add(iso(first));
  }
  // Counted from a fixed Sunday so the same weeks are picked every day.
  const sunday = end - ((((end - Date.UTC(2024, 0, 7)) / DAY) % 7) * DAY);
  for (let w = 0; w < 13; w += 1) if (sunday - w * 7 * DAY > Date.parse(START)) dates.add(iso(sunday - w * 7 * DAY));
  return [...dates].filter((d) => d <= latest).sort();
}

/** Turn a stored row into points, leaving out days with no price. */
export const toPoints = (dates, prices) => dates.map((date, i) => ({ date, price: prices[i] })).filter((p) => p.price > 0);

/** The last recorded price on or before a day. */
export const priceOn = (points, day) => points.filter((p) => p.date <= day).at(-1) ?? null;

export function inRange(points, months) {
  if (!months || !points.length) return points;
  const from = new Date(points.at(-1).date);
  from.setUTCMonth(from.getUTCMonth() - months);
  return points.filter((p) => p.date >= iso(from));
}

async function getJSON(url) {
  const res = await fetch(url);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${res.status} from ${url}`);
  return res.json();
}

/** { finish: points } for one card, or {} when nothing is recorded. */
export async function loadHistory(productId) {
  const [dates, shard] = await Promise.all([
    getJSON('data/history/dates.json'), getJSON(`data/history/${Math.floor(productId / SHARD)}.json`)]);
  const rows = shard?.[productId];
  if (!dates || !rows) return {};
  return Object.fromEntries(Object.entries(rows).map(([finish, prices]) => [finish, toPoints(dates, prices)]).filter(([, p]) => p.length));
}

const usd = (n) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const axisUsd = (n) => (n >= 10 || n === 0 ? `$${Math.round(n).toLocaleString('en-US')}` : usd(n));
export const longDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const shortDate = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', timeZone: 'UTC' });

/** Round axis values that cover the prices. */
export function ticks(low, high) {
  const rough = (high - low || high || 1) / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough);
  const list = [];
  for (let i = Math.floor(low / step); ; i += 1) {
    list.push(Number((i * step).toFixed(4)));
    if (i * step >= high) return list;
  }
}

function svg(tag, attributes, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attributes)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Draw one finish. Calls onPick(point) as the visitor moves over or keys through it. */
export function drawGraph(points, width, onPick) {
  const height = 220;
  const [left, right, top, bottom] = [58, 14, 12, 28];
  const prices = points.map((p) => p.price);
  const scale = ticks(Math.min(...prices), Math.max(...prices));
  const [t0, t1] = [Date.parse(points[0].date), Date.parse(points.at(-1).date)];
  const x = (p) => (t1 === t0 ? (left + width - right) / 2 : left + ((Date.parse(p.date) - t0) / (t1 - t0)) * (width - left - right));
  const y = (v) => height - bottom - ((v - scale[0]) / (scale.at(-1) - scale[0])) * (height - top - bottom);

  const root = svg('svg', { viewBox: `0 0 ${width} ${height}`, class: 'graph', role: 'slider', tabindex: 0, 'aria-label': 'Price history. Use the arrow keys to move through the dates.', 'aria-valuemin': 0, 'aria-valuemax': points.length - 1 });
  for (const v of scale) {
    root.append(svg('line', { x1: left, x2: width - right, y1: y(v), y2: y(v), class: 'grid' }),
      svg('text', { x: left - 8, y: y(v) + 4, 'text-anchor': 'end' }, axisUsd(v)));
  }
  root.append(svg('text', { x: left, y: height - 6 }, shortDate(points[0].date)));
  if (shortDate(points[0].date) !== shortDate(points.at(-1).date)) root.append(svg('text', { x: width - right, y: height - 6, 'text-anchor': 'end' }, shortDate(points.at(-1).date)));
  root.append(svg('path', { d: points.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)} ${y(p.price).toFixed(1)}`).join(''), class: 'line' }));
  const guide = svg('line', { y1: top, y2: height - bottom, class: 'guide' });
  const dot = svg('circle', { r: 5, class: 'dot' });
  root.append(guide, dot);

  let at = points.length - 1;
  const pick = (i, tell = true) => {
    at = Math.max(0, Math.min(points.length - 1, i));
    const p = points[at];
    guide.setAttribute('x1', x(p)); guide.setAttribute('x2', x(p));
    dot.setAttribute('cx', x(p)); dot.setAttribute('cy', y(p.price));
    root.setAttribute('aria-valuenow', at);
    root.setAttribute('aria-valuetext', `${longDate(p.date)}, ${usd(p.price)}`);
    if (tell) onPick(p);
  };
  const follow = (e) => {
    const box = root.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * width;
    pick(points.reduce((best, p, i) => (Math.abs(x(p) - px) < Math.abs(x(points[best]) - px) ? i : best), 0));
  };
  root.addEventListener('pointermove', follow);
  root.addEventListener('pointerdown', follow);
  root.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: points.length - 1 }[e.key];
    if (move === undefined) return;
    e.preventDefault();
    pick(move);
  });
  pick(at, false);
  root.show = (point) => pick(points.indexOf(point), false);
  return root;
}
