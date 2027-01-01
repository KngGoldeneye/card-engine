// The part of Card Engine that needs private keys or AI. It runs on Cloudflare.
// - CardSight AI: past sales, eBay listings, photo matching, versions,
//   population counts and set checklists. The free plan has 750 searches a month.
// - Workers AI: reading and grading photos, and comparing pictures. Free up to a
//   daily limit, and nothing is charged beyond it on the free plan.
// Photos are passed on to be read and are never stored here.
import { conditionPrompt, conditionSchema, readPrompt, readSchema, similarity, tidyCondition, tidyRead } from './vision.js';

const API = 'https://api.cardsight.ai/v1';
const MAX_PHOTO = 6 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// CardSight allows limited, short-term caching only.
const HOUR = 3600;
const SEARCHES = {
  // Auctions are completed sales; Buy It Now records here are only asking prices.
  '/sales': { path: 'pricing/search', params: { listing_type: 'auction', limit: '500' }, keep: 6 * HOUR },
  '/listings': { path: 'marketplace/search', params: { source: 'ebay', limit: '100' }, keep: 600 },
};
const LOOKERS = ['@cf/qwen/qwen3.8-27b', '@cf/meta/llama-4-scout-17b-16e-instruct'];
const VECTORS = '@cf/google/embeddinggemma-2';

class Refused extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; }
}

const reply = (body, status, origin) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}),
  },
});

/** Pass on only what the site shows. */
const trimSale = (r) => ({
  title: r.title,
  price: r.price,
  date: (r.date ?? r.end_date)?.slice(0, 10) ?? null,
  auction: r.listing_type === 'auction',
  source: r.source,
  url: r.url,
  image: r.image_url,
  parallel: r.parallel_name ?? null,
  grade: r.grade ? `${r.grade.company_name} ${r.grade.grade_value}` : null,
  card: r.matched_card ? {
    id: r.matched_card.card_id,
    setId: r.matched_card.set?.set_id ?? null,
    name: r.matched_card.name,
    number: r.matched_card.number ?? '',
    set: [r.matched_card.set?.year, r.matched_card.set?.release, r.matched_card.set?.name].filter(Boolean).join(' '),
  } : null,
});

const version = (p) => ({ id: p.id, name: p.name, run: p.numberedTo ?? null });

const trimCard = (c) => ({
  id: c.id ?? null,
  setId: c.setId ?? null,
  name: c.name ?? '',
  number: c.number ?? '',
  set: [c.releaseYear ?? c.year, c.releaseName, c.setName].filter(Boolean).join(' '),
  run: c.numberedTo ?? null,
  features: c.attributes ?? [],
  versions: (c.parallels ?? c.parallelSuggestions ?? []).map((p) => ({ ...version(p), sure: p.confidence ?? null })),
});

const trimSlab = (g) => (g ? {
  company: g.company?.name ?? null,
  grade: g.grade?.value ?? null,
  condition: g.grade?.condition ?? null,
  qualifier: g.qualifier?.code ?? null,
  cert: g.certNumber ?? null,
  subgrades: g.subgrades ?? null,
  label: Array.isArray(g.labelText) ? g.labelText.join(' ') : typeof g.labelText === 'string' ? g.labelText : null,
  sure: g.confidence ?? null,
} : null);

const allowance = (env) => Number(env.MONTHLY_SEARCHES) || 750;
const countUsed = async (env) => {
  const res = await fetch(`${API}/subscription/`, { headers: { 'X-API-Key': env.CARDSIGHT_API_KEY.trim() } });
  return { status: res.status, used: res.ok ? (await res.json()).calls ?? null : null };
};

/** Was a search refused because the month is used up, or only for being too quick? */
async function monthIsOver(env, status) {
  if (status === 402) return true;
  const count = await countUsed(env).catch(() => null);
  if (count?.used != null) return count.used >= allowance(env);
  // It had over a second to recover, so refusing even the count means no allowance is left.
  return status === 429 && [402, 429].includes(count?.status);
}

/** One call to CardSight, tried twice when it has a brief outage. */
async function cardsight(env, path, options = {}) {
  if (!env.CARDSIGHT_API_KEY) throw new Refused(503, 'The API key is missing');
  const ask = () => fetch(`${API}/${path}`, { ...options, headers: { ...options.headers, 'X-API-Key': env.CARDSIGHT_API_KEY.trim() } });
  let res = await ask();
  if (res.status >= 500) res = await ask();
  if (res.status === 429) { // usually only the limit of four calls a second
    await new Promise((r) => setTimeout(r, 1300));
    res = await ask();
  }
  if ([402, 403, 429].includes(res.status)) {
    console.error('CardSight refused', res.status, (await res.text()).slice(0, 200));
    if (await monthIsOver(env, res.status)) throw new Refused(429, 'This month\u2019s searches are used up', { monthly: true });
    if (res.status === 429) throw new Refused(429, 'Too many searches');
  }
  if (res.status === 404) return null;
  if (res.status === 400) throw new Refused(400, 'CardSight could not use that');
  if (!res.ok) throw new Error(`CardSight answered ${res.status}`);
  return res.json();
}

/** Reuse an answer for a short while instead of spending another search. */
async function remembered(context, name, keep, make) {
  const cache = globalThis.caches?.default;
  const key = new Request(`https://card-engine.cache${name}`);
  const hit = await cache?.match(key);
  if (hit) return hit.json();
  const body = await make();
  const store = cache?.put(key, new Response(JSON.stringify(body), { headers: { 'Cache-Control': `max-age=${keep}` } }));
  if (store) context.waitUntil(store);
  return body;
}

const parseJSON = (text) => {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) return null;
  try { return JSON.parse(text.slice(start, end + 1)); } catch { return null; }
};

/** Ask a vision model about photos and get JSON back, with a second model as backup. */
async function look(env, models, prompt, schema, photos) {
  if (!env.AI) throw new Refused(503, 'AI is not switched on');
  const messages = [{ role: 'user', content: [{ type: 'text', text: prompt }, ...photos.map((url) => ({ type: 'image_url', image_url: { url } }))] }];
  let last = null;
  const failed = [];
  for (const model of models) {
    try {
      const out = await env.AI.run(model, {
        messages, max_tokens: 900, temperature: 0,
        response_format: { type: 'json_schema', json_schema: model.includes('qwen') ? { name: 'answer', schema } : schema },
        ...(model.includes('qwen') ? { chat_template_kwargs: { enable_thinking: false } } : {}),
      });
      const text = out?.response ?? out?.choices?.[0]?.message?.content;
      const answer = text && typeof text === 'object' ? text : parseJSON(String(text ?? ''));
      if (answer) return { answer, model: model.split('/').pop(), failed };
      last = new Error(`gave no JSON: ${String(text ?? '').slice(0, 120)}`);
      failed.push(last.message);
    } catch (error) {
      last = error;
      failed.push(String(error.message).slice(0, 200));
      console.error(model, error.message);
    }
  }
  if (/neuron|limit|quota|4006|3036/i.test(last?.message ?? '')) throw new Refused(429, 'The free daily AI allowance is used up');
  throw last;
}

const isPhoto = (s) => typeof s === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s.slice(0, 200)) && s.length < MAX_PHOTO;

async function photosFrom(request, most) {
  const body = await request.json().catch(() => null);
  const photos = (body?.photos ?? []).slice(0, most);
  if (!photos.length || !photos.every(isPhoto)) throw new Refused(400, 'Send a JPEG, PNG or WebP photo');
  return { photos, body };
}

async function vector(env, url) {
  const out = await env.AI.run(VECTORS, { messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url } }] }], dimensions: 256 });
  const found = out?.data?.[0]?.embedding ?? out?.data?.[0];
  if (!Array.isArray(found)) throw new Error('No picture vector came back');
  return found;
}

async function catalogPicture(id) {
  const res = await fetch(`https://tcgplayer-cdn.tcgplayer.com/product/${id}_200w.jpg`, { cf: { cacheTtl: 86400 } });
  if (!res.ok) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:image/jpeg;base64,${btoa(binary)}`;
}

const cleanQuery = (s) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

const GET = {
  /** What a card is, its versions and its population counts. Two or three searches. */
  async '/card'(url, env, context) {
    let id = url.searchParams.get('id');
    const q = cleanQuery(url.searchParams.get('q'));
    if (!id && (q.length < 3 || q.length > 100)) throw new Refused(400, 'Bad search');
    if (id && !UUID.test(id)) throw new Refused(400, 'Bad card');
    return remembered(context, `/card?${new URLSearchParams(id ? { id } : { q })}`, 12 * HOUR, async () => {
      let guess = false;
      if (!id) {
        const found = await cardsight(env, `catalog/search?${new URLSearchParams({ q, type: 'card', take: '5' })}`);
        id = found?.results?.[0]?.id;
        guess = true;
        if (!id) return { card: null, population: null };
      }
      const [card, population] = await Promise.all([cardsight(env, `catalog/cards/${id}`), cardsight(env, `population/card/${id}`).catch((e) => { if (e.status === 429) throw e; return null; })]);
      const companies = (v) => (v?.grading_companies ?? []).map((c) => ({
        name: c.name, total: c.total_population, asOf: c.last_synced_at?.slice(0, 10) ?? null,
        grades: (c.grading_types ?? []).flatMap((t) => t.grades ?? []).filter((g) => g.population > 0).map((g) => ({ grade: g.grade, count: g.population })),
      }));
      return {
        guess,
        card: card ? trimCard(card) : null,
        population: population ? {
          total: population.total_population,
          base: companies(population.base),
          versions: (population.parallels ?? []).map((p) => ({ name: p.parallel_name, total: p.total_population, companies: companies(p) })),
        } : null,
      };
    });
  },

  /** How many searches this month has used. */
  async '/usage'(url, env, context) {
    return remembered(context, '/usage', 120, async () => ({ used: (await countUsed(env)).used, limit: allowance(env) }));
  },

  /** One page of a set's checklist, shown while a visitor looks at that set. */
  async '/set'(url, env, context) {
    const id = url.searchParams.get('id') ?? '';
    const page = Number(url.searchParams.get('page') ?? 0);
    if (!UUID.test(id) || !Number.isInteger(page) || page < 0 || page > 30) throw new Refused(400, 'Bad set');
    return remembered(context, `/set?id=${id}&page=${page}`, 12 * HOUR, async () => {
      const found = await cardsight(env, `catalog/sets/${id}/cards?${new URLSearchParams({ take: '100', skip: String(page * 100), sort: 'number' })}`);
      return { total: found?.total_count ?? 0, page, cards: (found?.cards ?? []).map(trimCard) };
    });
  },
};
for (const [path, kind] of Object.entries(SEARCHES)) {
  GET[path] = (url, env, context) => {
    const q = cleanQuery(url.searchParams.get('q'));
    if (q.length < 3 || q.length > 100) throw new Refused(400, 'Bad search');
    return remembered(context, `${path}?${new URLSearchParams({ q })}`, kind.keep, async () => {
      const found = await cardsight(env, `${kind.path}?${new URLSearchParams({ q, ...kind.params })}`);
      return { asOf: new Date().toISOString(), sales: (found?.results ?? []).filter((r) => r.price > 0 && r.title).map(trimSale) };
    });
  };
}

const POST = {
  /** Match one or more cards in a photo against CardSight's picture catalogue. One search. */
  async '/identify'(request, env) {
    const type = request.headers.get('Content-Type') ?? '';
    if (!/^image\/(jpeg|png|webp)$/.test(type)) throw new Refused(400, 'Send a JPEG, PNG or WebP photo');
    const photo = await request.arrayBuffer();
    if (!photo.byteLength || photo.byteLength > MAX_PHOTO) throw new Refused(413, 'That photo is too large');
    const slab = new URL(request.url).searchParams.get('slab') === '1';
    const found = await cardsight(env, `identify/card${slab ? '?slabOnly=true' : ''}`, { method: 'POST', headers: { 'Content-Type': type }, body: photo });
    return {
      seen: found?.detectedCount ?? found?.detections?.length ?? 0,
      cards: (found?.detections ?? []).map((d) => ({
        sure: d.confidence ?? null,
        card: d.card && (d.card.id || d.card.setId) ? trimCard(d.card) : null,
        others: (d.card?.suggestions ?? []).map(trimCard),
        slab: trimSlab(d.grading),
      })),
      notes: (found?.messages ?? []).map((m) => m.message).filter(Boolean),
    };
  },

  /** Read the words on a card or slab. Uses the free AI allowance, not a search. */
  async '/read'(request, env) {
    const { photos } = await photosFrom(request, 1);
    const { answer, model, failed } = await look(env, LOOKERS, readPrompt, readSchema, photos);
    return { ...tidyRead(answer), model, failed };
  },

  /** Estimate a card's condition from its front, its back and close-ups of the corners. */
  async '/grade'(request, env) {
    const { photos, body } = await photosFrom(request, 4);
    const { answer, model, failed } = await look(env, LOOKERS, conditionPrompt(body.views, body.measured), conditionSchema, photos);
    return { ...tidyCondition(answer, body.wear, body.views), model, failed };
  },

  /** Compare a photo with catalogue pictures by turning each into a vector. */
  async '/match'(request, env) {
    const { photos, body } = await photosFrom(request, 1);
    const ids = [...new Set((body.ids ?? []).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 20);
    if (!ids.length) throw new Refused(400, 'Nothing to compare with');
    if (!env.AI) throw new Refused(503, 'AI is not switched on');
    const mine = await vector(env, photos[0]);
    const scores = await Promise.all(ids.map(async (id) => {
      try {
        const picture = await catalogPicture(id);
        return picture ? { id, score: similarity(mine, await vector(env, picture)) } : null;
      } catch (error) { console.error('match', error.message); return null; }
    }));
    return { scores: scores.filter(Boolean).sort((a, b) => b.score - a.score) };
  },
};

export default {
  async fetch(request, env, context) {
    const asked = request.headers.get('Origin');
    const origin = env.ALLOWED_ORIGINS.split(',').includes(asked) ? asked : null;
    const url = new URL(request.url);

    if (url.pathname === '/') return reply({ ok: true, key: Boolean(env.CARDSIGHT_API_KEY), ai: Boolean(env.AI) }, 200, origin);
    if (request.method === 'OPTIONS' && origin) {
      return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' } });
    }
    const routes = { GET, POST }[request.method];
    if (!routes || !Object.hasOwn(routes, url.pathname)) return reply({ error: 'Not found' }, 404, origin);
    if (!origin) return reply({ error: 'This service only answers Card Engine' }, 403, null);

    try {
      const visitor = request.headers.get('CF-Connecting-IP') ?? 'unknown';
      const limit = request.method === 'POST' ? env.PHOTO_LIMIT : env.LIMIT;
      if (limit && !(await limit.limit({ key: visitor })).success) throw new Refused(429, 'Too many searches');
      const answer = request.method === 'GET' ? await GET[url.pathname](url, env, context) : await POST[url.pathname](request, env, context);
      return reply(answer, 200, origin);
    } catch (error) {
      if (error instanceof Refused) return reply({ error: error.message, ...error.extra }, error.status, origin);
      console.error(url.pathname, error.message);
      return reply({ error: 'The service did not answer' }, 502, origin);
    }
  },
};
