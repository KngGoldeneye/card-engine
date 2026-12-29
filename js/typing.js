// Suggestions under the search box while someone types.
import { suggestions } from './suggest.js';
import { el } from './ui.js';

export function setupSuggestions(input, box, choose) {
  let at = -1;
  let ticket = 0;
  let wait = 0;
  const items = () => [...box.children];
  const close = () => { box.hidden = true; box.replaceChildren(); at = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const mark = (i) => {
    const list = items();
    if (!list.length) return;
    at = (i + list.length) % list.length;
    list.forEach((li, n) => li.setAttribute('aria-selected', String(n === at)));
    input.setAttribute('aria-activedescendant', list[at].id);
    list[at].scrollIntoView({ block: 'nearest' });
  };
  const pick = (text) => { ticket += 1; input.value = text; close(); choose(); };

  input.addEventListener('input', () => {
    clearTimeout(wait);
    const mine = ++ticket;
    const typed = input.value.trim();
    if (typed.length < 2) { close(); return; }
    wait = setTimeout(async () => {
      const found = await suggestions(typed).catch(() => []);
      if (mine !== ticket || document.activeElement !== input) return;
      if (!found.length || (found.length === 1 && found[0].toLowerCase() === typed.toLowerCase())) { close(); return; }
      at = -1;
      box.replaceChildren(...found.map((text, i) => el('li', { id: `suggestion-${i}`, textContent: text, attrs: { role: 'option', 'aria-selected': 'false' },
        // Pointer down, not click: the box closes when the input loses focus.
        on: { pointerdown: (e) => { e.preventDefault(); }, click: () => pick(text) } })));
      box.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    }, 140);
  });
  input.addEventListener('keydown', (e) => {
    if (box.hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); mark(at + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); mark(at < 0 ? -1 : at - 1); }
    else if (e.key === 'Escape') { e.preventDefault(); ticket += 1; close(); }
    else if (e.key === 'Enter' && at >= 0) { e.preventDefault(); pick(items()[at].textContent); }
  });
  input.addEventListener('blur', () => { ticket += 1; close(); });
  input.form?.addEventListener('submit', () => { ticket += 1; close(); });
}
