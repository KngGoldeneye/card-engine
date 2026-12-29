// Small pieces shared by every page.

export const $ = (id) => document.getElementById(id);
export const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
export const count = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export function el(tag, props = {}, ...children) {
  const { attrs, on, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  for (const [k, v] of Object.entries(attrs ?? {})) if (v != null) node.setAttribute(k, v);
  for (const [k, f] of Object.entries(on ?? {})) node.addEventListener(k, f);
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}

export const picture = (card, src) => {
  const frame = el('span', { className: card.sealed ? 'art whole' : 'art' }, el('span', { className: 'art-name', textContent: card.name }));
  if (src) {
    const img = el('img', { src, alt: '', loading: 'lazy', decoding: 'async' });
    img.addEventListener('error', () => img.remove());
    frame.append(img);
  }
  return frame;
};

export const sticker = (price) => el('span', {
  className: price === null ? 'sticker none' : 'sticker',
  textContent: price === null ? 'No price' : usd.format(price),
});

export const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener', textContent: text });
export const options = (select, list) => select.replaceChildren(...list.map(([value, text]) => el('option', { value, textContent: text })));

let hide = 0;
/** A short message at the bottom of the screen, also read aloud by screen readers. */
export function say(text) {
  const box = $('toast');
  box.textContent = text;
  box.classList.add('on');
  clearTimeout(hide);
  hide = setTimeout(() => box.classList.remove('on'), 3500);
}

/** Let the page be used while a list with thousands of cards is drawn in steps. */
export function drawInSteps(list, draw, size = 60) {
  let at = 0;
  const more = el('button', { type: 'button', className: 'plain-button', textContent: 'Show more' });
  const box = el('ul', { className: 'pockets' });
  const step = () => {
    box.append(...list.slice(at, at + size).map(draw));
    at += size;
    more.hidden = at >= list.length;
  };
  more.addEventListener('click', step);
  step();
  return [box, more];
}
