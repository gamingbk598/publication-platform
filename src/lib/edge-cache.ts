/**
 * EDGE CACHE (Phase 7) — Cloudflare Cache API layer for public pages.
 *
 * Public pages render from Supabase on every request, which is correct for a
 * multi-author platform (new articles appear instantly, no rebuild needed)
 * but wasteful for the 99% of visitors who arrive between edits. This module
 * lets the Worker check Cloudflare's edge cache first:
 *
 *   1. First request for a URL  → render normally, then store in the edge
 *      cache with a short s-maxage. Response header: `x-edge-cache: MISS`.
 *   2. Requests within the TTL → served straight from the edge cache: no
 *      rendering, no Supabase queries, tiny CPU. Header: `x-edge-cache: HIT`.
 *
 * A cached miss also stops counting a second time when it matters most —
 * cached responses are served by the edge without re-running the page.
 *
 * What is NEVER cached (enforced by isCacheablePublicRequest + store guards):
 *   - anything under /studio or /api (auth, dashboards, editorial data)
 *   - any request with a query string (e.g. /search?q=…)
 *   - non-GET requests
 *   - non-200 responses (404s, redirects) and responses that set cookies
 *   - everything in `astro dev` (dev stays uncached so edits show instantly)
 *
 * Staleness budget: HTML is at most 5 minutes old at the edge, plus a
 * stale-while-revalidate window of 10 minutes where the stale copy is served
 * while a fresh one is generated. A newly published article is therefore
 * visible to visitors within ~5 minutes without any deploy or purge step.
 */

/** Minimal shape of the Workers Cache API (avoids needing workers types). */
interface EdgeCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

function getEdgeCache(): EdgeCache | undefined {
  const caches = (globalThis as { caches?: { default?: EdgeCache } }).caches;
  return caches?.default;
}

interface CachePolicy {
  /** How long the visitor's browser may reuse the response. */
  browserTtl: number;
  /** How long the Cloudflare edge cache may reuse it (s-maxage). */
  edgeTtl: number;
  /** Extra window where a stale copy is served while refreshing. */
  swr: number;
}

function cachePolicyFor(pathname: string): CachePolicy {
  if (pathname === '/robots.txt') return { browserTtl: 86400, edgeTtl: 86400, swr: 0 };
  // Generated from site settings — capped at 10 minutes at the edge so a
  // newly-pasted AdSense publisher ID shows up here quickly.
  if (pathname === '/ads.txt') return { browserTtl: 3600, edgeTtl: 600, swr: 0 };
  if (pathname === '/sitemap.xml') return { browserTtl: 3600, edgeTtl: 3600, swr: 0 };
  if (pathname === '/rss.xml') return { browserTtl: 300, edgeTtl: 600, swr: 0 };
  // Public HTML pages: browsers always revalidate, the edge absorbs the load.
  return { browserTtl: 0, edgeTtl: 300, swr: 600 };
}

function isCacheableContentType(contentType: string): boolean {
  return (
    contentType.startsWith('text/html') ||
    contentType.startsWith('application/xml') ||
    contentType.startsWith('text/xml') ||
    contentType.startsWith('application/rss+xml') ||
    contentType.startsWith('text/plain')
  );
}

/** Should this request be served from the edge cache? See the header comment. */
export function isCacheablePublicRequest(url: URL, request: Request): boolean {
  if (request.method !== 'GET') return false;
  if (url.search !== '') return false;
  const path = url.pathname;
  if (path.startsWith('/studio') || path.startsWith('/api')) return false;
  return true;
}

/**
 * Look the request up in the edge cache. Returns the cached response with an
 * `x-edge-cache: HIT` header, or null on miss (or if caching is unavailable —
 * cache failures must never take the site down).
 */
export async function readEdgeCache(request: Request): Promise<Response | null> {
  const cache = getEdgeCache();
  if (!cache) return null;
  try {
    const hit = await cache.match(request);
    if (!hit) return null;
    const headers = new Headers(hit.headers);
    headers.set('x-edge-cache', 'HIT');
    headers.set('age', hit.headers.get('age') ?? '0');
    return new Response(hit.body, { status: hit.status, statusText: hit.statusText, headers });
  } catch {
    return null;
  }
}

/**
 * Store a freshly rendered response in the edge cache (best effort) and
 * return it with proper Cache-Control headers. Responses that are not
 * cache-safe (non-200, set-cookie, unexpected content types) pass through
 * untouched.
 */
export async function writeEdgeCache(request: Request, response: Response): Promise<Response> {
  const cache = getEdgeCache();
  if (!cache) return response;
  if (response.status !== 200) return response;
  if (response.headers.get('set-cookie')) return response;
  if (!isCacheableContentType(response.headers.get('content-type') ?? '')) return response;

  const policy = cachePolicyFor(new URL(request.url).pathname);
  const directives = ['public', `max-age=${policy.browserTtl}`, `s-maxage=${policy.edgeTtl}`];
  if (policy.swr > 0) directives.push(`stale-while-revalidate=${policy.swr}`);

  const headers = new Headers(response.headers);
  headers.set('cache-control', directives.join(', '));
  headers.set('x-edge-cache', 'MISS');
  const cached = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });

  try {
    await cache.put(request, cached.clone());
  } catch {
    // A failed cache write must never break the response.
  }
  return cached;
}
