import type { APIRoute } from 'astro';
import { json } from '../../../lib/studio-articles';

/**
 * GET /api/studio/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD&bucket=day|week|month
 *
 * Editors and the owner only. Runs the analytics_* SQL functions under the
 * signed-in session (each one re-checks the role server-side too) and returns
 * every dashboard section in one payload. Also triggers the 120-day retention
 * prune in the background — the dashboard doubles as the housekeeper.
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

  const [overview, series, sources, audience, articles] = await Promise.all([
    sb.rpc('analytics_overview', { p_from: from, p_to: to }),
    sb.rpc('analytics_series', { p_from: from, p_to: to, p_bucket: bucket }),
    sb.rpc('analytics_sources', { p_from: from, p_to: to }),
    sb.rpc('analytics_audience', { p_from: from, p_to: to }),
    sb.rpc('analytics_articles', { p_from: from, p_to: to }),
  ]);

  // Most likely cause: migration 0008 not applied yet. Say so, clearly.
  if (overview.error) {
    return json(
      {
        error:
          'Analytics is not set up in the database yet — run supabase/migrations/0008_analytics.sql in the Supabase SQL Editor.',
      },
      503,
    );
  }

  // Background housekeeping: drop raw events older than 120 days.
  void sb.rpc('analytics_prune', { p_days: 120 }).catch(() => {});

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
};
