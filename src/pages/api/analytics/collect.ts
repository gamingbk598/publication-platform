import type { APIRoute } from 'astro';
import { getSupabaseAdminClient } from '../../../lib/supabase/server';

/**
 * POST /api/analytics/collect — public beacon endpoint for first-party
 * analytics. The tracker on the public site sends:
 *
 *   { t: 'view', path, vid, sid, ref }                    — on page load
 *   { t: 'eng', path, vid, sid, secs, scroll }            — on page leave
 *
 * Rules:
 *   - only public paths are recorded (/studio, /api, bots are ignored)
 *   - visitor/session tokens are salted with a deployment secret before
 *     storing, so no raw client identifier ever reaches the database
 *   - everything is best-effort: this endpoint never fails loudly — a
 *     tracking problem must never break page loads
 *   - inserts run through the service-role client (the events table has no
 *     INSERT policy at all; the dashboard reads aggregates through the
 *     analytics_* SQL functions)
 */

/** Best-effort UA sniffing (labels only — no exact versions needed here). */
function classifyUA(ua: string): { device: string; browser: string; os: string } | null {
  const u = ua.toLowerCase();
  // Skip known bots and uptime checkers entirely.
  if (/bot|crawl|spider|slurp|bingpreview|lighthouse|headlesschrome/.test(u)) return null;

  const device = /ipad|tablet|playbook|silk/.test(u)
    ? 'tablet'
    : /mobi|android|iphone/.test(u)
      ? 'mobile'
      : 'desktop';

  let browser = 'other';
  if (u.includes('edg/')) browser = 'edge';
  else if (u.includes('opr/') || u.includes('opera')) browser = 'opera';
  else if (u.includes('samsungbrowser')) browser = 'samsung internet';
  else if (u.includes('firefox/') || u.includes('fxios')) browser = 'firefox';
  else if (u.includes('chrome/') || u.includes('crios')) browser = 'chrome';
  else if (u.includes('safari/')) browser = 'safari';

  let os = 'other';
  if (u.includes('windows')) os = 'windows';
  else if (u.includes('android')) os = 'android';
  else if (u.includes('iphone') || u.includes('ipad') || u.includes('ios')) os = 'ios';
  else if (u.includes('mac os x') || u.includes('macintosh')) os = 'macos';
  else if (u.includes('linux')) os = 'linux';

  return { device, browser, os };
}

/** Referrer host bucket ("direct" when none / unparseable). */
function referrerHost(ref: unknown): string {
  if (typeof ref !== 'string' || ref.length === 0) return 'direct';
  try {
    const host = new URL(ref).hostname.replace(/^www\./i, '');
    return host || 'direct';
  } catch {
    return 'direct';
  }
}

/** Stable uuid-shaped SHA-256 of a client token, salted per deployment. */
async function hashedId(raw: unknown, fallback: string, salt: string): Promise<string> {
  const value =
    typeof raw === 'string' && raw.length >= 8 && raw.length <= 128 ? raw : fallback;
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`dyy:${salt}:${value}`),
  );
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}

const clampInt = (v: unknown, min: number, max: number): number => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
};

export const POST: APIRoute = async ({ request }) => {
  try {
    // Works for both fetch(application/json) and sendBeacon(text/plain).
    const raw = await request.text();
    let body: Record<string, unknown> | null = null;
    try {
      body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
    } catch {
      body = null;
    }
    if (!body) return new Response(null, { status: 204 });

    const event = body.t === 'eng' ? 'engagement' : body.t === 'view' ? 'view' : null;
    if (!event) return new Response(null, { status: 204 });

    // Only public pages are tracked; staff surfaces are none of analytics'
    // business, and API/artifact paths are noise.
    const path = typeof body.path === 'string' ? body.path.slice(0, 300) : '';
    if (
      !path.startsWith('/') ||
      path.startsWith('/studio') ||
      path.startsWith('/api') ||
      path === '/rss.xml' ||
      path === '/sitemap.xml' ||
      path === '/robots.txt'
    ) {
      return new Response(null, { status: 204 });
    }

    const ua = request.headers.get('user-agent') ?? '';
    const classified = classifyUA(ua);
    if (!classified) return new Response(null, { status: 204 });

    // Approximate country from Cloudflare's request metadata (Workers only).
    const cf = (request as Request & { cf?: { country?: string } }).cf;
    const country = typeof cf?.country === 'string' && cf.country ? cf.country : null;

    const slugMatch = path.match(/^\/article\/([a-z0-9-]+)/);
    const articleSlug = event === 'view' && slugMatch ? slugMatch[1] : null;

    // Salt: a stable per-deployment value that never lives in the repo.
    const salt = (import.meta.env.PUBLIC_SUPABASE_ANON_KEY as string | undefined) ?? 'no-salt';

    const row = {
      event,
      path,
      article_slug: articleSlug,
      visitor_id: await hashedId(body.vid, `anon-${event}`, salt),
      session_id: await hashedId(body.sid, `anon-session-${Date.now()}`, salt),
      referrer_host: referrerHost(body.ref),
      country,
      device: classified.device,
      browser: classified.browser,
      os: classified.os,
      scroll_pct: event === 'engagement' ? clampInt(body.scroll, 0, 100) : null,
      engaged_seconds: event === 'engagement' ? clampInt(body.secs, 0, 7200) : null,
    };

    const admin = getSupabaseAdminClient();
    const { error } = await admin.from('analytics_events').insert(row);
    if (error) console.warn(`[analytics] insert failed: ${error.message}`);
  } catch (err) {
    // Swallow: the beacon must never surface an error to readers.
    console.warn('[analytics] collect error (ignored):', err);
  }

  return new Response(null, { status: 204 });
};
