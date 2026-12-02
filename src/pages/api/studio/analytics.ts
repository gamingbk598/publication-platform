import type { APIRoute } from 'astro';
import { json } from '../../../lib/studio-articles';

/**
 * GET /api/studio/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD&bucket=day|week|month
 *
 * Editors and the owner only. Runs the analytics_* SQL functions under the
 * signed-in session (each one re-checks the role server-side too) and returns
 * every dashboard section in one payload. Also triggers the 120-day retention
 * prune in the background — the dashboard doubles as the housekeeper.
 *
 * Failures report the REAL database error (message + code) instead of a
 * guess, so a broken setup is diagnosable in one dashboard load.
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const isoDaysAgo = (days: number): string =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

export const GET: APIRoute = async ({ url, locals }) => {
  if (!locals.supabase || !locals.profile) return json({ error: 'Authentication required' }, 401);
  if (locals.profile.role === 'author') return json({ error: 'Editors only' }, 403);
  const sb = locals.supabase;

  // ── Date range: defaults to the last 28 days (today included). ──────────
  let from = url.searchParams.get('from') ?? '';
  let to = url.searchParams.get('to') ?? '';
  if (!DATE_RE.test(from)) from = isoDaysAgo(27);
  if (!DATE_RE.test(to)) to = isoDaysAgo(0);
  if (from > to) [from, to] = [to, from];

  const bucketParam = url.searchParams.get('bucket');
  const bucket = bucketParam === 'week' || bucketParam === 'month' ? bucketParam : 'day';

  try {
    const [overview, series, sources, audience, articles] = await Promise.all([
      sb.rpc('analytics_overview', { p_from: from, p_to: to }),
      sb.rpc('analytics_series', { p_from: from, p_to: to, p_bucket: bucket }),
      sb.rpc('analytics_sources', { p_from: from, p_to: to }),
      sb.rpc('analytics_audience', { p_from: from, p_to: to }),
      sb.rpc('analytics_articles', { p_from: from, p_to: to }),
    ]);

    // Surface the REAL database error instead of guessing the cause. The
    // most common case is migration 0008 not being applied (or not fully
    // applied) in Supabase, so add that hint when the functions are missing.
    const failed = [overview, series, sources, audience, articles].find((r) => r.error);
    if (failed?.error) {
      const msg = failed.error.message || 'unknown database error';
      const missing = /does not exist|could not find the function|schema cache|PGRST202/i.test(msg);
      return json(
        {
          error: `Analytics query failed: ${msg}`,
          ...(missing
            ? {
                hint: 'The analytics_* functions were not found — run supabase/migrations/0008_analytics.sql in the Supabase SQL Editor.',
              }
            : {}),
        },
        500,
      );
    }

    // Background housekeeping: drop raw events older than 120 days. Note:
    // supabase-js builders are thenables, NOT native Promises — they have
    // then() but no .catch(), so call .catch() only after wrapping in
    // Promise.resolve() (or just await inside a try/catch).
    void Promise.resolve(sb.rpc('analytics_prune', { p_days: 120 })).catch(() => {});

    return json({
      from,
      to,
      bucket,
      overview: overview.data ?? {},
      series: series.data ?? [],
      sources: sources.data ?? [],
      audience: audience.data ?? { countries: [], devices: [], browsers: [], os: [] },
      articles: articles.data ?? [],
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return json({ error: `Analytics request failed: ${message}` }, 500);
  }
};
