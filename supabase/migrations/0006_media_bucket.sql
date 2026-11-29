-- ═══════════════════════════════════════════════════════════════════════════
-- 0006 — MEDIA LIBRARY (Phase 8): Supabase Storage bucket
--
-- Binary image files live in Supabase Storage (public `media` bucket), the
-- existing public.media table (created in 0001) holds the metadata rows.
--
-- Why Supabase Storage and not Cloudflare R2 (as originally sketched in 0001):
--   - R2 requires a payment card on the Cloudflare account even for its free
--     tier — this project stays strictly zero-budget with no card anywhere.
--   - Supabase Storage includes 1 GB free with no card, no new account and
--     no new Worker bindings: uploads reuse the existing service-role admin
--     client, reads are plain public URLs.
--   - public.media.object_key stores the Storage path and `url` the public
--     URL, so a later move to R2 (or S3) only touches the upload endpoint,
--     never the schema.
--
-- Run this in the Supabase SQL editor (dashboard → SQL → New query), exactly
-- like migrations 0001–0005.
-- ═══════════════════════════════════════════════════════════════════════════

-- Public bucket: objects are served over plain HTTPS URLs (og:image, <img>),
-- which is right for published editorial images.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media',
  'media',
  true,
  10485760, -- 10 MB, matches the size check on public.media.size_bytes
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']
)
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Note on storage.objects RLS: no write policies are needed. Uploads happen
-- exclusively through the /api/studio/media endpoint, which runs under the
-- service-role admin client (bypasses RLS) after the studio middleware has
-- authenticated the user. The endpoint — not bucket policies — decides who
-- may upload. Reads need no policy because the bucket is public and files
-- are fetched via their public URLs, not the storage API.
