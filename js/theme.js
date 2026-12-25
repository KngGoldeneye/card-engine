// The visitor picks one color; everything else is derived from it.

export const SWATCHES = [
  ['Playmat green', '#17493c'], ['Binder blue', '#22345c'], ['Plum', '#4b2a55'],
  ['Cherry', '#8c1f35'], ['Black', '#16161a'], ['Paper', '#f4f5f7'],
  ['Sky', '#bfe0f5'], ['Bubblegum', '#f7c6d9'],
];

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Black or white text, whichever contrasts more. */
export const inkFor = (hex) => (luminance(hex) > 0.179 ? '#000000' : '#ffffff');

export function setupTheme(container, picker) {
  const apply = (hex) => {
    const ink = inkFor(hex);
    const root = document.documentElement.style;
    root.setProperty('--base', hex);
    root.setProperty('--ink', ink);
    root.setProperty('--away', ink === '#ffffff' ? '#000000' : '#ffffff');
    root.colorScheme = ink === '#ffffff' ? 'dark' : 'light';
    picker.value = hex;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', hex);
    for (const b of container.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.color === hex));
    try { localStorage.setItem('card-engine-color', hex); } catch { /* private mode */ }
  };
  for (const [name, hex] of SWATCHES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.color = hex;
    b.style.background = hex;
    b.title = name;
    b.setAttribute('aria-label', name);
    b.addEventListener('click', () => apply(hex));
    container.append(b);
  }
  picker.addEventListener('input', () => apply(picker.value));
  let saved = null;
  try { saved = localStorage.getItem('card-engine-color'); } catch { /* private mode */ }
  apply(/^#[0-9a-f]{6}$/i.test(saved ?? '') ? saved : SWATCHES[0][1]);
}
