# Performance & Caching (Phase 7)

How the site stays fast and cheap on the Cloudflare Workers free plan,
and how to verify every layer is working.

## The three caching layers

```
Visitor request
  |
  1. BROWSER CACHE  -- hit? --> done, zero requests
  |
  2. WORKERS ASSETS -- hit? --> served from the edge asset store
  |   (404 page, favicon,    (no Worker invocation at all)
  |    hashed /_astro/* JS/CSS)
  |
  3. EDGE CACHE (Cache API) -- hit? --> served from the edge cache
  |   (public HTML, sitemap,   (Worker runs but does zero rendering,
  |    RSS, robots.txt)         zero Supabase queries)
  |
  miss --> Worker renders the page, queries Supabase,
           response is stored in the edge cache for next time
```

## Layer 1 — Browser cache

`public/_headers` (applied automatically by the Cloudflare assets binding —
the build logs `✨ Parsed 2 valid header rules`):

| Path | Header | Why |
|---|---|---|
| `/_astro/*` | `public, max-age=31536000, immutable` | Filenames are content-hashed — the URL can never go stale |
| `/favicon.svg` | `public, max-age=86400` | Changes only on redeploy |

## Layer 2 — Prerendered static assets

`src/pages/404.astro` exports `export const prerender = true`. It is rendered
to plain HTML at build time (`dist/client/404.html`) and served by
Cloudflare's asset store without ever starting the Worker.

Anything that reads runtime state (cookies, query params, the database)
must NOT be prerendered — that's why only the 404 page qualifies.

## Layer 3 — Edge cache for public pages (the big one)

`src/lib/edge-cache.ts` + `src/middleware.ts`. On a cache miss the page
renders normally and the response is stored in `caches.default` (Cloudflare's
edge cache) with `s-maxage`. Every later request inside that window is a
cache hit: no rendering, no Supabase round trips, minimal CPU time.

| Content | Browser TTL | Edge TTL | Stale-while-revalidate |
|---|---|---|---|
| Public HTML pages | 0 (always revalidate) | 5 min | 10 min |
| `/rss.xml` | 5 min | 10 min | — |
| `/sitemap.xml` | 1 h | 1 h | — |
| `/robots.txt` | 24 h | 24 h | — |

**Never cached** (enforced in code, see `edge-cache.ts`):

- everything under `/studio` and `/api` — auth flows and editorial data
- any request with a query string (e.g. `/search?q=…`)
- non-GET requests
- non-200 responses (404s, redirects)
- responses that set cookies
- everything in `astro dev` — local development is never cached, so edits
  show instantly

## Freshness: when do new articles appear?

A published article becomes visible within **~5 minutes** on HTML pages
(10 min worst case during the stale-while-revalidate window). The sitemap
updates within an hour. If a fresh view is ever needed immediately,
redeploying (`npm run deploy`) is not required — just wait out the TTL.

## How to verify it works

```sh
curl -s -D - -o /dev/null https://publication-platform.did-you-hear.workers.dev/ | grep -i cache
curl -s -D - -o /dev/null https://publication-platform.did-you-hear.workers.dev/ | grep -i cache
```

- First request: `x-edge-cache: MISS` (or `HIT` if you're on a warm edge)
- Second request: `x-edge-cache: HIT` and the same `etag`

The `x-edge-cache: HIT|MISS` header is set by `edge-cache.ts` purely for
verification. In the Cloudflare dashboard, check **Workers & Pages →
publication-platform → Metrics**: cached requests show near-zero CPU time.

## Tuning

All TTLs live in one function: `cachePolicyFor()` in `src/lib/edge-cache.ts`.
Shorter = fresher content, more Worker invocations. Longer = faster and
cheaper, more staleness. The current values are a sensible default for a
small-to-mid publication on the free tier (100k Worker requests/day).
