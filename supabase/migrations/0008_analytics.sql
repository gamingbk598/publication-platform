-- ============================================================================
-- MIGRATION 0008: Website analytics
-- ============================================================================
-- First-party, privacy-friendly analytics for the public site.
--
-- Storage design: one compact row per tracked event (~200 bytes incl. indexes).
-- A page view fires a 'view' event; when the reader leaves the page the
-- tracker sends one 'engagement' event with dwell time (seconds) and the
-- deepest scroll percentage reached. Raw events older than 120 days are
-- pruned by analytics_prune() (called from the studio dashboard), so the
-- table plateaus at a small, predictable size — no unbounded growth in the
-- shared database.
--
-- Identity is anonymous: the browser generates a random visitor id
-- (localStorage) and session id (sessionStorage, 30-min inactivity). The
-- collect endpoint salt-hashes both before storing, so no raw client
-- identifier ever reaches the database (same idea as poll voter tokens).
--
-- Access model:
--   * writes: ONLY the service-role client inside POST
--     /api/analytics/collect (no INSERT policy at all)
--   * reads: editors and the owner, but ONLY through the aggregate
--     RPCs below (analytics_overview / _series / _sources / _audience /
--     _articles) — every RPC re-checks the role server-side, and raw
--     event rows are never exposed to any client.

-- ── Event type ──────────────────────────────────────────────────────────

create type public.analytics_event as enum ('view', 'engagement');

-- ── Events table ──────────────────────────────────────────────────────

create table public.analytics_events (
  id bigint generated always as identity primary key,
  ts timestamptz not null default now(),
  day date not null default current_date,     -- bucketed for fast range scans
  visitor_id uuid not null,                   -- salted hash of the browser token
  session_id uuid not null,                   -- salted hash of the session token
  event public.analytics_event not null,
  path text not null check (char_length(path) between 1 and 300),
  article_slug text,                          -- set only on /article/<slug> pages
  referrer_host text not null default 'direct',
  country text,                               -- from request.cf.country (approx.)
  device text not null default 'other',       -- desktop / mobile / tablet
  browser text not null default 'other',
  os text not null default 'other',
  scroll_pct smallint check (scroll_pct is null or scroll_pct between 0 and 100),
  engaged_seconds int check (engaged_seconds is null or engaged_seconds between 0 and 7200)
);

create index analytics_events_day_idx on public.analytics_events (day);
create index analytics_events_slug_day_idx on public.analytics_events (article_slug, day);

alter table public.analytics_events enable row level security;

-- No INSERT policy: the public never writes directly. The single gate is the
-- collect endpoint, which validates + inserts through the service-role
-- client (RLS does not apply to it).
create policy "analytics readable by editors"
  on public.analytics_events for select
  to authenticated
  using (public.is_editor_or_above());

-- ── Overview ──────────────────────────────────────────────────────────

create or replace function public.analytics_overview(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_editor_or_above() then raise exception 'Editors only'; end if;

  return jsonb_build_object(
    'pageviews', count(*) filter (where event = 'view'),
    'visitors', count(distinct visitor_id) filter (where event = 'view'),
    'sessions', count(distinct session_id) filter (where event = 'view'),
    -- a session counts as engaged once any page in it was open >= 10 seconds
    'engagedSessions', count(distinct session_id)
      filter (where event = 'engagement' and engaged_seconds >= 10),
    'totalEngagedSeconds', coalesce(sum(engaged_seconds) filter (where event = 'engagement'), 0),
    'avgScroll', coalesce(round(avg(scroll_pct) filter (where event = 'engagement')::numeric, 1), 0)
  )
  from public.analytics_events
  where day between p_from and p_to;
end;
$$;

-- ── Time series (bucket: day / week / month) ──────────────────────────────

create or replace function public.analytics_series(p_from date, p_to date, p_bucket text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_editor_or_above() then raise exception 'Editors only'; end if;
  if p_bucket not in ('day', 'week', 'month') then
    raise exception 'p_bucket must be day, week or month';
  end if;

  -- NOTE: aggregates cannot be nested (count(*) inside jsonb_agg() throws
  -- "aggregate function calls cannot be nested"), so we aggregate per
  -- bucket in a subquery first, then jsonb_agg the grouped rows.
  return coalesce((
    select jsonb_agg(row_to_json(s)::jsonb order by s.bucket)
    from (
      select to_char(date_trunc(p_bucket, ts), 'YYYY-MM-DD') as bucket,
             count(*) as views,
             count(distinct visitor_id) as visitors,
             count(distinct session_id) as sessions
      from public.analytics_events
      where day between p_from and p_to and event = 'view'
      group by date_trunc(p_bucket, ts)
    ) s
  ), '[]'::jsonb);
end;
$$;

-- ── Traffic sources ─────────────────────────────────────────────────────

create or replace function public.analytics_sources(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_editor_or_above() then raise exception 'Editors only'; end if;

  return coalesce((
    select jsonb_agg(row_to_json(s)::jsonb order by s.views desc)
    from (
      select referrer_host as source,
             count(*) as views,
             count(distinct visitor_id) as visitors
      from public.analytics_events
      where day between p_from and p_to and event = 'view'
      group by referrer_host
      order by count(*) desc
      limit 12
    ) s
  ), '[]'::jsonb);
end;
$$;

-- ── Audience breakdowns ───────────────────────────────────────────────────

create or replace function public.analytics_audience(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_editor_or_above() then raise exception 'Editors only'; end if;

  return jsonb_build_object(
    'countries', coalesce((
      select jsonb_agg(row_to_json(d)::jsonb order by d.views desc)
      from (
        select coalesce(country, 'Unknown') as key, count(*) as views, count(distinct visitor_id) as visitors
        from public.analytics_events
        where day between p_from and p_to and event = 'view'
        group by 1 order by 2 desc limit 12
      ) d
    ), '[]'::jsonb),
    'devices', coalesce((
      select jsonb_agg(row_to_json(d)::jsonb order by d.views desc)
      from (
        select device as key, count(*) as views, count(distinct visitor_id) as visitors
        from public.analytics_events
        where day between p_from and p_to and event = 'view'
        group by 1 order by 2 desc limit 12
      ) d
    ), '[]'::jsonb),
    'browsers', coalesce((
      select jsonb_agg(row_to_json(d)::jsonb order by d.views desc)
      from (
        select browser as key, count(*) as views, count(distinct visitor_id) as visitors
        from public.analytics_events
        where day between p_from and p_to and event = 'view'
        group by 1 order by 2 desc limit 12
      ) d
    ), '[]'::jsonb),
    'os', coalesce((
      select jsonb_agg(row_to_json(d)::jsonb order by d.views desc)
      from (
        select os as key, count(*) as views, count(distinct visitor_id) as visitors
        from public.analytics_events
        where day between p_from and p_to and event = 'view'
        group by 1 order by 2 desc limit 12
      ) d
    ), '[]'::jsonb)
  );
end;
$$;

-- ── Per-article analytics ─────────────────────────────────────────────────

create or replace function public.analytics_articles(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_editor_or_above() then raise exception 'Editors only'; end if;

  return coalesce((
    select jsonb_agg(row_to_json(a)::jsonb order by a.views desc)
    from (
      select e.article_slug as slug,
             a2.title as title,
             a2.status as status,
             e.views as views,
             e.readers as readers,
             e.avg_seconds as avg_seconds,
             e.avg_scroll as avg_scroll
      from (
        select article_slug,
               count(*) filter (where event = 'view') as views,
               count(distinct visitor_id) filter (where event = 'view') as readers,
               round(coalesce(avg(engaged_seconds) filter (where event = 'engagement'), 0)::numeric, 0) as avg_seconds,
               round(coalesce(avg(scroll_pct) filter (where event = 'engagement'), 0)::numeric, 0) as avg_scroll
        from public.analytics_events
        where day between p_from and p_to
          and article_slug is not null
          and event in ('view', 'engagement')
        group by article_slug
      ) e
      join public.articles a2 on a2.slug = e.article_slug
    ) a
  ), '[]'::jsonb);
end;
$$;

-- ── Retention: prune raw events older than p_days ─────────────────────────

create or replace function public.analytics_prune(p_days int default 120)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted int;
begin
  if not public.is_editor_or_above() then raise exception 'Editors only'; end if;
  if p_days < 7 then p_days := 7; end if;

  delete from public.analytics_events
  where day < current_date - p_days;
  get diagnostics deleted = row_count;
  return deleted;
end;
$$;

-- Aggregate RPCs: editors+ only (each re-checks the role anyway, this keeps
-- anonymous API keys from even calling them).
revoke all on function public.analytics_overview(date, date) from anon, public;
revoke all on function public.analytics_series(date, date, text) from anon, public;
revoke all on function public.analytics_sources(date, date) from anon, public;
revoke all on function public.analytics_audience(date, date) from anon, public;
revoke all on function public.analytics_articles(date, date) from anon, public;
revoke all on function public.analytics_prune(int) from anon, public;
grant execute on function public.analytics_overview(date, date) to authenticated;
grant execute on function public.analytics_series(date, date, text) to authenticated;
grant execute on function public.analytics_sources(date, date) to authenticated;
grant execute on function public.analytics_audience(date, date) to authenticated;
grant execute on function public.analytics_articles(date, date) to authenticated;
grant execute on function public.analytics_prune(int) to authenticated;
