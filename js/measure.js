// Measuring a card in a photo: finding it, straightening it, and checking its
// centering and whitening. Everything here works on plain pixel arrays
// ({ width, height, data } as in ImageData), so it can be tested without a browser.

export const CARD = { width: 500, height: 700 };

const at = (img, x, y) => { const i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const median = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };
const medianColor = (colors) => [0, 1, 2].map((c) => median(colors.map((p) => p[c])));

/** The four corners of the whole picture. */
export const wholePhoto = (img) => [[0, 0], [img.width - 1, 0], [img.width - 1, img.height - 1], [0, img.height - 1]];

/**
 * Find the card: the area that differs from the colour around the photo's rim.
 * Returns corners clockwise from the top left, or null when it is not clear.
 */
export function findCard(img) {
  const { width: w, height: h } = img;
  const rim = [];
  for (let i = 0; i < 160; i += 1) {
    const x = Math.floor((i / 160) * w);
    const y = Math.floor((i / 160) * h);
    rim.push(at(img, x, 2), at(img, x, h - 3), at(img, 2, y), at(img, w - 3, y));
  }
  const ground = medianColor(rim);
  const spread = median(rim.map((p) => apart(p, ground)));
  if (spread > 45) return null; // a busy background
  const limit = Math.max(38, spread * 3);
  const step = Math.max(1, Math.round(Math.max(w, h) / 500));
  const [cols, rows] = [Math.floor(w / step), Math.floor(h / step)];
  const on = new Uint8Array(cols * rows);
  for (let y = 0; y < rows; y += 1) for (let x = 0; x < cols; x += 1) on[y * cols + x] = apart(at(img, x * step, y * step), ground) > limit ? 1 : 0;
  // Keep the largest connected area, so specks on the table do not count.
  const seen = new Uint8Array(cols * rows);
  let best = [];
  for (let s = 0; s < on.length; s += 1) {
    if (!on[s] || seen[s]) continue;
    const area = [s];
    seen[s] = 1;
    for (let k = 0; k < area.length; k += 1) {
      const p = area[k];
      const px = p % cols;
      for (const q of [px > 0 ? p - 1 : -1, px < cols - 1 ? p + 1 : -1, p - cols, p + cols]) if (q >= 0 && q < on.length && on[q] && !seen[q]) { seen[q] = 1; area.push(q); }
    }
    if (area.length > best.length) best = area;
  }
  if (best.length < cols * rows * 0.08) return null;
  const points = best.map((p) => [(p % cols) * step, Math.floor(p / cols) * step]);
  // The card's corners reach furthest towards the photo's corners. For a tilted
  // card the furthest points along other directions give a better fit, so try several.
  let found = null;
  for (let a = -45; a < 45; a += 3) {
    const r = (a * Math.PI) / 180;
    const [c, s] = [Math.cos(r), Math.sin(r)];
    let [l, rr, t, b] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of points) { const u = x * c + y * s; const v = -x * s + y * c; if (u < l) l = u; if (u > rr) rr = u; if (v < t) t = v; if (v > b) b = v; }
    const size = (rr - l) * (b - t);
    if (!found || size < found.size) found = { size, corners: [[l, t], [rr, t], [rr, b], [l, b]].map(([u, v]) => [u * c - v * s, u * s + v * c]), wide: rr - l, tall: b - t };
  }
  if (found.wide > found.tall) found = { ...found, corners: [found.corners[3], found.corners[0], found.corners[1], found.corners[2]], wide: found.tall, tall: found.wide };
  const shape = found.wide / found.tall;
  if (shape < 0.5 || shape > 0.95 || best.length * step * step < found.size * 0.6) return null;
  return found.corners.map(([x, y]) => [Math.min(w - 1, Math.max(0, x)), Math.min(h - 1, Math.max(0, y))]);
}

/** The projective map that takes the card rectangle to four points in the photo. */
function mapTo(corners, W, H) {
  const from = [[0, 0], [W, 0], [W, H], [0, H]];
  const m = [];
  from.forEach(([x, y], i) => { const [u, v] = corners[i]; m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); });
  for (let i = 0; i < 8; i += 1) {
    let p = i;
    for (let r = i + 1; r < 8; r += 1) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r;
    if (Math.abs(m[p][i]) < 1e-9) return null;
    [m[i], m[p]] = [m[p], m[i]];
    for (let r = 0; r < 8; r += 1) if (r !== i) { const f = m[r][i] / m[i][i]; for (let c = i; c < 9; c += 1) m[r][c] -= f * m[i][c]; }
  }
  const h = m.map((row, i) => row[8] / row[i]);
  return (x, y) => { const d = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / d, (h[3] * x + h[4] * y + h[5]) / d]; };
}

/** Cut the area between four corners out of a photo and straighten it. */
export function straighten(img, corners, W = CARD.width, H = CARD.height) {
  const to = mapTo(corners, W, H);
  if (!to) return null;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const [u, v] = to(x + 0.5, y + 0.5);
      const fx = Math.min(img.width - 1.001, Math.max(0, u - 0.5));
      const fy = Math.min(img.height - 1.001, Math.max(0, v - 0.5));
      const [x0, y0] = [Math.floor(fx), Math.floor(fy)];
      const [a, b] = [fx - x0, fy - y0];
      const [x1, y1] = [Math.min(img.width - 1, x0 + 1), Math.min(img.height - 1, y0 + 1)];
      const o = (y * W + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        const p = (px, py) => img.data[(py * img.width + px) * 4 + c];
        data[o + c] = (p(x0, y0) * (1 - a) + p(x1, y0) * a) * (1 - b) + (p(x0, y1) * (1 - a) + p(x1, y1) * a) * b;
      }
      data[o + 3] = 255;
    }
  }
  return { width: W, height: H, data };
}

/** How wide the border is on each side, or null for a side without a clear border. */
export function findBorders(card) {
  const { width: w, height: h } = card;
  const side = (depth, across, pixel) => {
    const found = [];
    for (let i = 0; i < 41; i += 1) {
      const t = Math.round(across * (0.2 + (0.6 * i) / 40));
      const edge = medianColor([6, 7, 8, 9, 10].map((d) => pixel(d, t)));
      for (let d = 8; d < depth * 0.25; d += 1) {
        if ([0, 1, 2].every((k) => apart(pixel(d + k, t), edge) > 48)) { found.push(d); break; }
      }
    }
    if (found.length < 25) return null;
    const m = median(found);
    // Lines that agree are a border; scattered ones are artwork.
    return median(found.map((d) => Math.abs(d - m))) > depth * 0.012 + 1 ? null : m;
  };
  return {
    left: side(w, h, (d, t) => at(card, d, t)), right: side(w, h, (d, t) => at(card, w - 1 - d, t)),
    top: side(h, w, (d, t) => at(card, t, d)), bottom: side(h, w, (d, t) => at(card, t, h - 1 - d)),
  };
}

/** Centering as collectors write it, with the best grade that allows. */
export function centering({ left, right, top, bottom }) {
  const pair = (a, b) => (a && b ? Math.round((Math.max(a, b) / (a + b)) * 100) : null);
  const [across, down] = [pair(left, right), pair(top, bottom)];
  const worst = Math.max(across ?? 0, down ?? 0);
  if (!worst) return { across: null, down: null, cap: null };
  const cap = worst <= 55 ? 10 : worst <= 60 ? 9 : worst <= 65 ? 8 : worst <= 70 ? 7 : worst <= 80 ? 6 : worst <= 85 ? 5 : 4;
  return { across, down, cap };
}

const lightness = (p) => (Math.max(...p) + Math.min(...p)) / 2;
const colourful = (p) => Math.max(...p) - Math.min(...p);
const whitish = (p) => lightness(p) > 200 && colourful(p) < 40;

/**
 * Whitening: the share of each corner and edge whose colour has gone white.
 * A card with a white or pale border cannot be checked this way, so that is said instead.
 */
export function whitening(card) {
  const { width: w, height: h } = card;
  const along = [];
  for (let i = 0; i < 80; i += 1) {
    const x = Math.round(w * (0.2 + (0.6 * i) / 80));
    const y = Math.round(h * (0.2 + (0.6 * i) / 80));
    along.push(at(card, x, 9), at(card, x, h - 10), at(card, 9, y), at(card, w - 10, y));
  }
  const border = medianColor(along);
  if (lightness(border) > 190 && colourful(border) < 45) return { pale: true, corners: null, edges: null, worst: null };
  const lost = (p) => whitish(p) && apart(p, border) > 60;
  const radius = Math.round(w * 0.05); // real cards have rounded corners, so the very tip is background
  const box = Math.round(w * 0.075);
  const corner = (cx, cy) => {
    let [bad, all] = [0, 0];
    for (let y = 3; y < box; y += 1) {
      for (let x = 3; x < box; x += 1) {
        if (x < radius && y < radius && Math.hypot(radius - x, radius - y) > radius - 3) continue;
        all += 1;
        if (lost(at(card, cx ? w - 1 - x : x, cy ? h - 1 - y : y))) bad += 1;
      }
    }
    return bad / all;
  };
  const edge = (length, pixel) => {
    let [bad, all] = [0, 0];
    for (let t = box; t < length - box; t += 1) for (let d = 3; d < 8; d += 1) { all += 1; if (lost(pixel(t, d))) bad += 1; }
    return bad / all;
  };
  const corners = { 'top left': corner(0, 0), 'top right': corner(1, 0), 'bottom left': corner(0, 1), 'bottom right': corner(1, 1) };
  const edges = { top: edge(w, (t, d) => at(card, t, d)), bottom: edge(w, (t, d) => at(card, t, h - 1 - d)), left: edge(h, (t, d) => at(card, d, t)), right: edge(h, (t, d) => at(card, w - 1 - d, t)) };
  return { pale: false, corners, edges, worst: { corners: Math.max(...Object.values(corners)), edges: Math.max(...Object.values(edges)) } };
}

/** Is the photo sharp enough to judge? Compares neighbouring pixels across the card. */
export function sharpness(card) {
  let [sum, n] = [0, 0];
  for (let y = 2; y < card.height - 2; y += 3) {
    for (let x = 2; x < card.width - 2; x += 3) {
      const g = (a, b) => lightness(at(card, a, b));
      const d = 4 * g(x, y) - g(x - 1, y) - g(x + 1, y) - g(x, y - 1) - g(x, y + 1);
      sum += d * d; n += 1;
    }
  }
  return Math.sqrt(sum / n);
}
