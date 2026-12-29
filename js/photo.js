// Opening, shrinking and cutting up photos in the browser.

export async function openPhoto(file) {
  if (file.size > 40e6) throw new Error('too large');
  // createImageBitmap also applies the rotation phones store in a photo.
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* try the older way */ }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
}

export function toCanvas(source, most) {
  const [w, h] = [source.naturalWidth ?? source.width, source.naturalHeight ?? source.height];
  const scale = Math.min(1, most / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export const pixels = (canvas) => canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
export function fromPixels(img) {
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  canvas.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  return canvas;
}

export const toBlob = (canvas, quality = 0.88) => new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('no picture'))), 'image/jpeg', quality));
export const toText = (canvas, most = 1000, quality = 0.85) => toCanvas(canvas, most).toDataURL('image/jpeg', quality);
export const shrink = async (file, most) => toBlob(toCanvas(await openPhoto(file), most));

/** The four corners of a straightened card side by side, enlarged for a close look. */
export function cornerSheet(card) {
  const c = Math.round(card.width * 0.18);
  const sheet = document.createElement('canvas');
  sheet.width = 820;
  sheet.height = 820;
  const g = sheet.getContext('2d');
  g.fillStyle = '#808080';
  g.fillRect(0, 0, 820, 820);
  [[0, 0], [card.width - c, 0], [0, card.height - c], [card.width - c, card.height - c]].forEach(([x, y], i) => g.drawImage(card, x, y, c, c, (i % 2) * 420, Math.floor(i / 2) * 420, 400, 400));
  return sheet;
}

/** Cut a straightened binder page into its pockets, row by row. */
export function pockets(page, columns, rows) {
  const [w, h] = [page.width / columns, page.height / rows];
  const cut = [];
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < columns; c += 1) {
    const one = document.createElement('canvas');
    one.width = Math.round(w);
    one.height = Math.round(h);
    one.getContext('2d', { willReadFrequently: true }).drawImage(page, c * w, r * h, w, h, 0, 0, one.width, one.height);
    cut.push(one);
  }
  return cut;
}

/** Almost one colour all over: a pocket with no card in it. */
export function looksEmpty(canvas) {
  const small = pixels(toCanvas(canvas, 40));
  const values = [];
  for (let i = 0; i < small.data.length; i += 4) values.push((small.data[i] + small.data[i + 1] + small.data[i + 2]) / 3);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length) < 9;
}

/** Let someone drag the corners of a card. Returns { node, corners(), set(corners) }. */
export function cornerTool(canvas, start, label) {
  const NS = 'http://www.w3.org/2000/svg';
  const make = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const box = document.createElement('div');
  box.className = 'corner-tool';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', label);
  const svg = make('svg', { viewBox: `0 0 ${canvas.width} ${canvas.height}` });
  const shape = make('polygon', { class: 'outline' });
  svg.append(shape);
  let corners = start.map((p) => [...p]);
  const size = Math.max(canvas.width, canvas.height);
  const names = ['Top left', 'Top right', 'Bottom right', 'Bottom left'];
  const dots = corners.map((_, i) => {
    const dot = make('circle', { r: size * 0.028, class: 'handle', tabindex: 0, role: 'button', 'aria-label': `${names[i]} corner. Move it with the arrow keys.` });
    const move = (x, y) => { corners[i] = [Math.min(canvas.width - 1, Math.max(0, x)), Math.min(canvas.height - 1, Math.max(0, y))]; draw(); };
    dot.addEventListener('pointerdown', (e) => { e.preventDefault(); dot.setPointerCapture(e.pointerId); dot.focus(); });
    dot.addEventListener('pointermove', (e) => {
      if (!dot.hasPointerCapture(e.pointerId)) return;
      const r = svg.getBoundingClientRect();
      move(((e.clientX - r.left) / r.width) * canvas.width, ((e.clientY - r.top) / r.height) * canvas.height);
    });
    dot.addEventListener('keydown', (e) => {
      const by = size * (e.shiftKey ? 0.02 : 0.004);
      const go = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
      if (go) { e.preventDefault(); move(corners[i][0] + go[0], corners[i][1] + go[1]); }
    });
    svg.append(dot);
    return dot;
  });
  function draw() {
    shape.setAttribute('points', corners.map((p) => p.join(',')).join(' '));
    dots.forEach((d, i) => { d.setAttribute('cx', corners[i][0]); d.setAttribute('cy', corners[i][1]); });
  }
  draw();
  box.append(canvas, svg);
  return { node: box, corners: () => corners.map((p) => [...p]), set: (c) => { corners = c.map((p) => [...p]); draw(); } };
}
