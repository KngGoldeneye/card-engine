// The popup for when the month's shared searches are used up.

export const MONTHLY = 'This month\u2019s free searches are used up.';

/** Searches start again on the 1st. */
export function renews(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}

let shown = false;
/** Show the popup once per visit. After that the messages on the page are enough. */
export function monthlyLimit() {
  const box = typeof document === 'undefined' ? null : document.getElementById('limit');
  if (shown || !box || box.open) return;
  shown = true;
  document.getElementById('limit-date').textContent = renews().toLocaleDateString(undefined, { month: 'long', day: 'numeric', timeZone: 'UTC' });
  box.showModal();
}

export function setupLimit() {
  const box = document.getElementById('limit');
  document.getElementById('limit-close').addEventListener('click', () => box.close());
  box.addEventListener('click', (e) => { if (e.target === box) box.close(); });
}
