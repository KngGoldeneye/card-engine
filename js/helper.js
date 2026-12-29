// Talks to the Cloudflare helper for photos, versions, population and checklists.
import { SPORTS_API } from './config.js';

export const helperReady = Boolean(SPORTS_API);

async function ask(path, options, patient = false) {
  let res = null;
  for (let i = 0; i < 3; i += 1) {
    res = await fetch(`${SPORTS_API}${path}`, options).catch(() => null);
    // A whole binder page can reach the limit per minute, so it waits its turn.
    const busy = patient && res?.status === 429 && !/daily|allowance/.test(await res.clone().text());
    if (res && res.status < 500 && !busy) break;
    if (i < (busy ? 2 : 1)) await new Promise((r) => setTimeout(r, busy ? 20000 : 1200)); else break;
  }
  if (!res?.ok) {
    const body = await res?.json().catch(() => null);
    throw Object.assign(new Error(body?.error ?? 'No answer'), { status: res?.status ?? 0, limited: res?.status === 429, daily: /daily AI/.test(body?.error ?? '') });
  }
  return res.json();
}
const post = (path, body) => ask(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, true);

export const cardInfo = ({ id, q }) => ask(`/card?${new URLSearchParams(id ? { id } : { q: q.slice(0, 100) })}`);
export const usage = () => ask('/usage');
export const checklist = (id, page = 0) => ask(`/set?${new URLSearchParams({ id, page: String(page) })}`);
export const identify = (blob, slabOnly = false) => ask(`/identify${slabOnly ? '?slab=1' : ''}`, { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob }, true);
export const readPhoto = (photo) => post('/read', { photos: [photo] });
export const gradePhotos = (body) => post('/grade', body);
export const matchPhoto = (photo, ids) => post('/match', { photos: [photo], ids });

/** What to tell someone when the helper could not do it. */
export function trouble(error) {
  if (error.daily) return 'Today’s free AI checks are used up. They start again at midnight UTC.';
  if (error.limited) return 'Too many searches for now. Wait a minute and try again. If it keeps happening, this month’s free searches are used up.';
  if (error.status === 413) return 'That photo is too large. Try a smaller one.';
  return 'That did not work this time. Try again in a moment.';
}
