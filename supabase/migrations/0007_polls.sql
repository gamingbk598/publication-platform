-- ============================================================================
-- MIGRATION 0007: Reader opinion polls
-- ============================================================================
-- One optional poll per article, managed by the author or any editor in the
-- studio. Readers vote anonymously — no account needed:
--
--   * identity  = a long-lived HttpOnly cookie holding a random uuid token
--   * the vote insert runs ONLY through /api/polls/vote (service-role
--     client), so the unique (poll_id, voter_token) constraint is the wall:
--     a refresh, a second click, or a scripted replay can never create a
--     second vote from the same browser
--   * a salted SHA-256 hash of the caller's IP is stored as a secondary
--     anti-abuse signal (clearing cookies does not grant a second vote from
--     the same network); the hash is not reversible to an address
--   * individual vote rows are invisible to every API role (no SELECT
--     policies at all): the public only ever sees aggregates via poll_state()

-- ── Tables ─────────────────────────────────────────────────────────────────

create table public.polls (
  id uuid primary key default gen_random_uuid(),
  -- unique ⇒ at most one poll per article
  article_id uuid not null unique references public.articles (id) on delete cascade,
  question text not null check (char_length(question) between 1 and 200),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.polls (id) on delete cascade,
  -- position is assigned at creation; existing options keep theirs (renames
  -- happen in place so votes are never lost)
  position int not null default 0,
  label text not null check (char_length(label) between 1 and 100),
  unique (poll_id, position)
);

create table public.poll_votes (
  id bigint generated always as identity primary key,
  poll_id uuid not null references public.polls (id) on delete cascade,
  option_id uuid not null references public.poll_options (id) on delete cascade,
  voter_token uuid not null,
  ip_hash text,
  created_at timestamptz not null default now(),
  constraint poll_votes_once_per_voter unique (poll_id, voter_token)
);

create index poll_votes_ip_idx on public.poll_votes (poll_id, ip_hash);
create index poll_votes_option_idx on public.poll_votes (option_id);

alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes enable row level security;

-- ── RLS policies ───────────────────────────────────────────────────────────
-- polls / poll_options: readable by everyone once the article is published,
-- and by any active member (the studio needs them for unpublished drafts).
-- Writable by the article's author or any editor.

create policy "polls readable when published or member"
  on public.polls for select
  to anon, authenticated
  using (
    public.is_active_member()
    or exists (
      select 1 from public.articles a
      where a.id = polls.article_id
        and a.status = 'published'
        and a.published_at <= now()
    )
  );

create policy "polls managed by author or editors"
  on public.polls for all
  to authenticated
  using (
    public.is_editor_or_above()
    or exists (
      select 1 from public.articles a
      where a.id = polls.article_id
        and a.author_id = auth.uid()
    )
  )
  with check (
    public.is_editor_or_above()
    or exists (
      select 1 from public.articles a
      where a.id = polls.article_id
        and a.author_id = auth.uid()
    )
  );

create policy "poll options readable when published or member"
  on public.poll_options for select
  to anon, authenticated
  using (
    public.is_active_member()
    or exists (
      select 1 from public.polls p
      join public.articles a on a.id = p.article_id
      where p.id = poll_options.poll_id
        and a.status = 'published'
        and a.published_at <= now()
    )
  );

create policy "poll options managed by author or editors"
  on public.poll_options for all
  to authenticated
  using (
    exists (
      select 1 from public.polls p
      join public.articles a on a.id = p.article_id
      where p.id = poll_options.poll_id
        and (public.is_editor_or_above() or a.author_id = auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.polls p
      join public.articles a on a.id = p.article_id
      where p.id = poll_options.poll_id
        and (public.is_editor_or_above() or a.author_id = auth.uid())
    )
  );

-- poll_votes: deliberately NO policies. Inserts happen only inside
-- /api/polls/vote (service-role client, single gate); reads happen only
-- through the poll_state() aggregate below.

-- ── Public aggregate (SECURITY DEFINER) ──────────────────────────────────
-- Returns everything a reader's browser may see: the question, per-option
-- vote counts and percentages, the total, and (when a cookie token is
-- passed) which option THIS browser already voted for. Never exposes
-- individual rows.

create or replace function public.poll_state(
  p_poll_id uuid,
  p_voter_token uuid default null
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', p.id,
    'question', p.question,
    'total', t.total,
    'votedOptionId', (
      select v.option_id::text
      from public.poll_votes v
      where p_voter_token is not null
        and v.poll_id = p.id
        and v.voter_token = p_voter_token
      limit 1
    ),
    'options', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', o.id,
          'label', o.label,
          'votes', (select count(*) from public.poll_votes v where v.option_id = o.id),
          'pct', case t.total
                   when 0 then 0
                   else round(100.0 * (select count(*) from public.poll_votes v where v.option_id = o.id) / t.total, 1)
                 end
        ) order by o.position
      )
      from public.poll_options o
      where o.poll_id = p.id
    ), '[]'::jsonb)
  )
  from public.polls p
  cross join (
    select count(*)::numeric as total
    from public.poll_votes v2
    where v2.poll_id = p_poll_id
  ) t
  where p.id = p_poll_id;
$$;

grant execute on function public.poll_state(uuid, uuid) to anon, authenticated;
