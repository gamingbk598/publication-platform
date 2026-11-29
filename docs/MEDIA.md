# Media Library (Phase 8)

Image uploads for articles: hero images (cards + article pages + social
share previews) and inline images inside the article body.

## Storage: Supabase Storage, not Cloudflare R2

Binary files live in a **public Supabase Storage bucket called `media`**;
metadata lives in the existing `public.media` table (migration 0001).

Why not R2 (as originally sketched): R2 requires a credit card on the
Cloudflare account even for its free tier. This project is strictly
zero-budget, so images go to Supabase Storage instead — **1 GB free, no
card, no new account, no Worker binding changes**. If you outgrow it later,
`media.object_key` stores a plain storage key and `media.url` the public
URL, so moving to R2 only means rewriting the upload endpoint.

## One-time setup (you do this once)

Run the migration in the Supabase dashboard — **SQL Editor → New query**,
paste the full contents of `supabase/migrations/0006_media_bucket.sql`,
click **Run**. It creates the public `media` bucket (10 MB per-file limit,
image MIME types only). That's the entire setup.

## How it works

```
Editor (browser)                         Server (Worker)
─────────────                            ───────────────
1. Pick an image
2. Browser shrinks it            ──────► 3. POST /api/studio/media
   (max 1920 px, JPEG q85 —               (studio middleware already
   big photos stay small)                  authenticated the user)
                                          4. Service-role client uploads
                                             to Storage bucket `media`
                                          5. Metadata row in public.media
   ◄────────────────────────────          6. { id, url, altText }
7. "Save" sends featuredImageId
   + imageCaption                ──────► 8. PATCH /api/studio/articles/:id
                                             (validated, RLS-checked)
```

Public pages then join `articles.featured_image_id → media` in the same
query that loads the article, so images cost no extra requests.

## Where images appear

| Place | What shows |
|---|---|
| Homepage featured slot, article cards | Hero image (or the category gradient placeholder) |
| Article page hero | Hero image + its caption |
| `og:image` / `twitter:image` meta tags | Hero image → large share card on social/WhatsApp |
| Pages without an image | Branded default `/og-default.png` (1200×630) |
| Inline `image` body blocks | The uploaded image + optional caption |

## Limits & housekeeping

- **1 GB total** free storage; the browser-side downscale keeps a typical
  photo at 150–400 KB, so roughly 3,000–6,000 images fit.
- **10 MB per file** (enforced by the bucket, the endpoint and the
  `media.size_bytes` check constraint).
- JPEG, PNG, WebP, GIF, AVIF only.
- Removing a hero image in the editor only unlinks it from the article —
  the file stays in the bucket and `media` table (safe: other articles or
  body blocks may reference the same URL). Housekeeping of orphaned files
  is a manual/admin task for now.
- Storage policies: none needed. Uploads happen only through
  `/api/studio/media` (service-role, behind authentication); reads happen
  through plain public URLs.

## Verifying after deploy

1. Studio → open any article → **Hero image → Upload an image** — you
   should see a preview within a few seconds.
2. Save, then reload the article's public page (`View live ↗`) — the hero
   image replaces the gradient placeholder.
3. Check the page source (Ctrl+U) for `<meta property="og:image"` pointing
   at your uploaded image URL.
4. Paste the article URL into a WhatsApp/X chat (or
   opengraph.xyz) — the large share card should render.
5. Allow up to 5 minutes: public pages are edge-cached (see
   docs/PERFORMANCE.md), so a newly set hero image appears once the cache
   refreshes.
