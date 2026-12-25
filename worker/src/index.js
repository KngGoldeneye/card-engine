// Asks CardSight AI for past sports card sales on behalf of the Card Engine site.
// It keeps the API key private and briefly reuses answers to save the free allowance.

const API = 'https://api.cardsight.ai/v1/pricing/search';
const KEEP_SECONDS = 6 * 60 * 60; // CardSight allows limited, short-term caching only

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
const trim = (r) => ({
  title: r.title,
  price: r.price,
  date: r.date?.slice(0, 10) ?? null,
  source: r.source,
  url: r.url,
  image: r.image_url,
  parallel: r.parallel_name ?? null,
  grade: r.grade ? `${r.grade.company_name} ${r.grade.grade_value}` : null,
  card: r.matched_card ? {
    id: r.matched_card.card_id,
    name: r.matched_card.name,
    number: r.matched_card.number ?? '',
    set: [r.matched_card.set?.year, r.matched_card.set?.release, r.matched_card.set?.name].filter(Boolean).join(' '),
  } : null,
});

export default {
  async fetch(request, env, context) {
    const asked = request.headers.get('Origin');
    const origin = env.ALLOWED_ORIGINS.split(',').includes(asked) ? asked : null;
    const url = new URL(request.url);

    if (url.pathname === '/') return reply({ ok: true, key: Boolean(env.CARDSIGHT_API_KEY) }, 200, origin);
    if (url.pathname !== '/sales' || request.method !== 'GET') return reply({ error: 'Not found' }, 404, origin);
    if (!origin) return reply({ error: 'This service only answers Card Engine' }, 403, null);

    const query = (url.searchParams.get('q') ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (query.length < 3 || query.length > 100) return reply({ error: 'Bad search' }, 400, origin);
    if (!env.CARDSIGHT_API_KEY) return reply({ error: 'The API key is missing' }, 503, origin);

    const visitor = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (env.LIMIT && !(await env.LIMIT.limit({ key: visitor })).success) return reply({ error: 'Too many searches' }, 429, origin);

    const cache = globalThis.caches?.default;
    const saved = new Request(`https://card-engine.cache/sales?${new URLSearchParams({ q: query })}`);
    const hit = await cache?.match(saved);
    if (hit) return reply(await hit.json(), 200, origin);

    try {
      // Auctions are completed sales; Buy It Now records are only asking prices.
      const params = new URLSearchParams({ q: query, listing_type: 'auction', limit: '500' });
      const search = () => fetch(`${API}?${params}`, { headers: { 'X-API-Key': env.CARDSIGHT_API_KEY.trim() } });
      let res = await search();
      if (res.status >= 500) res = await search(); // brief outages usually pass at once
      if (res.status === 429 || res.status === 402) return reply({ error: 'The search allowance is used up' }, 429, origin);
      if (!res.ok) throw new Error(`CardSight answered ${res.status}`);
      const body = { sales: ((await res.json()).results ?? []).filter((r) => r.price > 0 && r.title).map(trim) };
      const keep = cache?.put(saved, new Response(JSON.stringify(body), { headers: { 'Cache-Control': `max-age=${KEEP_SECONDS}` } }));
      if (keep) context.waitUntil(keep);
      return reply(body, 200, origin);
    } catch (error) {
      console.error(error.message);
      return reply({ error: 'The price service did not answer' }, 502, origin);
    }
  },
};
