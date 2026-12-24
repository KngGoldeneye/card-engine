// Asks eBay for current listings on behalf of the Card Engine site.
// It keeps the eBay keys private and stores no eBay data.

const EBAY = 'https://api.ebay.com';
// eBay category ids for single cards. eBay takes one category per request.
const CATEGORIES = { game: ['183454'], sports: ['261328', '183050'] };

let token = null; // our own access key, reused until it expires

const reply = (body, status, origin) => new Response(JSON.stringify(body), {
  status,
  headers: {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}),
  },
});

async function getToken(env) {
  if (token && token.expires > Date.now()) return token.value;
  const res = await fetch(`${EBAY}/identity/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${env.EBAY_CLIENT_ID.trim()}:${env.EBAY_CLIENT_SECRET.trim()}`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials&scope=https%3A%2F%2Fapi.ebay.com%2Foauth%2Fapi_scope',
  });
  if (!res.ok) throw new Error(`eBay sign-in failed (${res.status})`);
  const data = await res.json();
  token = { value: data.access_token, expires: Date.now() + (data.expires_in - 120) * 1000 };
  return token.value;
}

async function listings(query, category, env) {
  const params = new URLSearchParams({
    q: query, category_ids: category, limit: '100',
    filter: 'buyingOptions:{FIXED_PRICE},priceCurrency:USD',
  });
  const res = await fetch(`${EBAY}/buy/browse/v1/item_summary/search?${params}`, {
    headers: { Authorization: `Bearer ${await getToken(env)}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US' },
  });
  if (res.status === 401) token = null;
  if (!res.ok) throw new Error(`eBay search failed (${res.status})`);
  // Pass on only what the site shows; nothing about sellers.
  return ((await res.json()).itemSummaries ?? [])
    .filter((item) => item.price?.currency === 'USD')
    .map((item) => {
      const shipping = item.shippingOptions?.[0]?.shippingCost?.value;
      return {
        id: item.itemId,
        title: item.title,
        price: Number(item.price.value),
        shipping: shipping === undefined ? null : Number(shipping),
        condition: item.condition ?? '',
        graded: item.conditionId === '2750',
        image: item.thumbnailImages?.[0]?.imageUrl ?? item.image?.imageUrl ?? null,
        url: item.itemWebUrl,
      };
    });
}

export default {
  async fetch(request, env) {
    const asked = request.headers.get('Origin');
    const origin = env.ALLOWED_ORIGINS.split(',').includes(asked) ? asked : null;
    const url = new URL(request.url);

    if (url.pathname === '/') return reply({ ok: true, keys: Boolean(env.EBAY_CLIENT_ID && env.EBAY_CLIENT_SECRET) }, 200, origin);
    if (url.pathname !== '/search' || request.method !== 'GET') return reply({ error: 'Not found' }, 404, origin);
    if (!origin) return reply({ error: 'This service only answers Card Engine' }, 403, null);

    const query = (url.searchParams.get('q') ?? '').trim();
    const categories = Object.hasOwn(CATEGORIES, url.searchParams.get('kind')) ? CATEGORIES[url.searchParams.get('kind')] : null;
    if (query.length < 2 || query.length > 100 || !categories) return reply({ error: 'Bad search' }, 400, origin);
    if (!env.EBAY_CLIENT_ID || !env.EBAY_CLIENT_SECRET) return reply({ error: 'eBay keys are missing' }, 503, origin);

    const visitor = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (env.LIMIT && !(await env.LIMIT.limit({ key: visitor })).success) return reply({ error: 'Too many searches' }, 429, origin);

    try {
      await getToken(env); // once, before the searches run side by side
      const found = await Promise.all(categories.map((c) => listings(query, c, env)));
      const unique = new Map(found.flat().map((item) => [item.id, item]));
      return reply({ asOf: new Date().toISOString(), items: [...unique.values()] }, 200, origin);
    } catch (error) {
      console.error(error.message);
      return reply({ error: 'eBay did not answer' }, 502, origin);
    }
  },
};
