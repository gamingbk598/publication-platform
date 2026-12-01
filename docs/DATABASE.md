# Database

Supabase PostgreSQL. All schema changes are version-controlled SQL migrations
in `supabase/migrations/`, applied in numeric order. Never edit the database
by hand and never edit an applied migration — write a new one.

## Migrations

| File | Contents |
| --- | --- |
| `0001_schema.sql` | Extensions, enums, all 13 tables, constraints, indexes, full-text search |
| `0002_functions.sql` | Role helpers, audit logging, `updated_at` triggers, signup trigger, publish guard |
| `0003_rls.sql` | Row Level Security policies on every table |
| `0004_seed.sql` | Initial categories, tags, site settings, disabled ad slots |
| `0005_fix_handle_new_user.sql` | Hotfixes: signup trigger returned text instead of the role enum (every signup failed), username truncation; `protect_role_change()` allows service_role to manage roles |
| `0006_media_bucket.sql` | Creates the public `media` storage bucket (10 MB per-file, images only) |
| `0007_polls.sql` | Reader opinion polls: `polls`, `poll_options`, `poll_votes`, public `poll_state()` aggregate |
| `0008_analytics.sql` | Website analytics: `analytics_events`, aggregate RPCs (`analytics_overview/_series/_sources/_audience/_articles`), `analytics_prune()` retention |

## Tables

| Table | Purpose | Public read? |
| --- | --- | --- |
| `profiles` | One row per user, linked to `auth.users`. Public fields only (username, name, bio, expertise, socials) + role/status. Email is never stored here. | Yes |
| `categories` | Sections with slug, SEO fields, order, active flag | Yes |
| `tags` | Free-form tags | Yes |
| `articles` | Core content: title, slug, JSON body, status, SEO fields, news metadata, FTS vector | Published only |
| `article_tags` | Many-to-many articles ↔ tags | Follows article |
| `article_revisions` | Immutable snapshots on every workflow action | Author + editors |
| `article_sources` | Source references for news articles | Follows article |
| `editorial_reviews` | Private feedback thread per article | Author + editors |
| `media` | Image metadata (files live in Supabase Storage, public `media` bucket — see MEDIA.md) | Yes |
| `invitations` | Invitation tokens (SHA-256 hash only), role, expiry | Editors only |
| `ad_slots` | Ad placements, disabled by default | Yes |
| `site_settings` | Key/value site configuration | Yes |
| `audit_logs` | Who did what, when | Owner only |
| `polls` | One optional reader poll per article (question + options; authors manage their own, editors any) | When the article is published |
| `poll_options` | Answer options of a poll (votes survive renames, positions never reshuffle) | When the article is published |
| `poll_votes` | Anonymous votes: cookie token + salted IP hash, unique per (poll, voter) — no direct reads, only aggregates | No (service-role endpoint only) |
| `analytics_events` | Anonymous analytics events (page views + engagement); written only by the collect endpoint, read only as aggregates | No (aggregate RPCs only) |

## Key constraints and guards

1. **Published articles must have `published_at`** and **scheduled ones must
   have `scheduled_at`** (CHECK constraints).
2. **News metadata is only allowed on `content_type = 'news'`** (CHECK).
3. **`guard_publish()` trigger**: only editors/owner can move an article into
   `published` or `scheduled`; publishing stamps `published_at` automatically.
4. **`protect_role_change()` trigger**: only the owner can change roles or
   suspend users.
5. **First user becomes owner**: `handle_new_user()` assigns `owner` to the
   first profile created on the platform, `author` to everyone after.

## Reader polls (migration 0007)

Anonymous, one vote per reader — no account required:

1. The reader's identity is a random uuid in an HttpOnly cookie (`pv`, 10
   years), minted by `/api/polls/vote`.
2. `poll_votes` has **no RLS policies at all**: votes are inserted only by
   the service-role client inside that endpoint (the single gate), and the
   public only ever sees aggregates through the `poll_state()` function.
3. The unique `(poll_id, voter_token)` constraint makes a second vote from
   the same browser impossible (refresh, replay, double click). A salted
   SHA-256 IP hash additionally blocks re-voting from the same network after
   cookie clearing; it is not reversible to an address.
4. Votes are only accepted while the poll's article is published.

## Scheduled publishing

There is no cron job. An article is publicly visible when
`status = 'published' AND published_at <= now()`. To schedule, the editor sets
status `scheduled` with `scheduled_at`, and a small server endpoint flips it to
`published` (with `published_at = scheduled_at`) once the time passes —
until then both the RLS policy and the query layer keep it invisible.

## Full-text search

`articles.search_vector` is a GENERATED column (weights: title A, subtitle B,
excerpt C) with a GIN index. Search query example:

```sql
select id, title, slug
from articles
where status = 'published'
  and published_at <= now()
  and search_vector @@ websearch_to_tsquery('english', $1)
order by ts_rank(search_vector, websearch_to_tsquery('english', $1)) desc;
```

## Website analytics (0008)

First-party, anonymous analytics, stored in `analytics_events` (one compact
row per page view / engagement event). Key properties:

1. Identity is a random visitor id (localStorage) and session id
   (sessionStorage, 30-min inactivity) generated in the browser; the collect
   endpoint salt-hashes both before storing, so no raw client identifier is
   ever persisted.
2. Events are written **only** by the service-role client inside
   `POST /api/analytics/collect` (the table has no INSERT policy). The
   public never reads raw rows either — the studio dashboard only sees
   aggregates through `analytics_overview()`, `analytics_series()`,
   `analytics_sources()`, `analytics_audience()`, `analytics_articles()`,
   each re-checking the editor role server-side.
3. Retention: raw events older than 120 days are pruned by
   `analytics_prune()`, which the studio dashboard fires on load — the table
   plateaus at a small, predictable size.

## Applying migrations

In the Supabase dashboard: **SQL Editor → New query → paste the file contents
→ Run**, in order 0001 → 0008, once each. (Supabase CLI `db push` is the
power-user alternative.) Verify in **Table Editor** that all tables exist
afterwards.
