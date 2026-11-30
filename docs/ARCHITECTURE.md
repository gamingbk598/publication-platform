# Architecture

One repository, two logically separated applications.

## System overview

```
                        READERS (public internet)
                                │
                                ▼
              ┌──────────────────────────────────┐
              │        CLOUDFLARE CDN            │
              │  (static assets, cache, SSL)     │
              └───────────────┬──────────────────┘
                              │
                              ▼
              ┌──────────────────────────────────┐
              │   ASTRO APP ON CLOUDFLARE WORKER │
              │  ┌────────────┐  ┌────────────┐  │
              │  │  PUBLIC    │  │  /STUDIO   │  │
              │  │  SITE      │  │  CMS       │  │
              │  │  (SSR)     │  │  (login-   │  │
              │  │            │  │   gated)   │  │
              │  └─────┬──────┘  └─────┬──────┘  │
              │        └──── API endpoints ──────┘│
              └───────┬──────────────┬────────────┘
                      │              │
                      ▼              ▼
        ┌──────────────────┐   ┌──────────────────────┐
        │   SUPABASE       │   │  SUPABASE STORAGE    │
        │   • PostgreSQL   │   │  • image files       │
        │   • Auth         │   │   (public `media`    │
        │   • Row Level    │   │    bucket)           │
        │     Security     │   │                      │
        └──────────────────┘   └──────────────────────┘
                      ▲
        ┌─────────────┴─────────────┐
        │  GITHUB  (source code)    │
        │  (version control)       │
        └───────────────────────────┘
```

## Layers and responsibilities

| Layer | Location | Responsibility |
| --- | --- | --- |
| Public website | `src/pages/` (except `studio/`), `src/layouts/public/` | Reader-facing pages, SEO metadata |
| Editorial CMS | `src/pages/studio/`, `src/layouts/dashboard/` | Protected management interface |
| Interactive islands | React components inside `src/components/` (`studio/`, `articles/`, `cards/`, `common/`, `navigation/`) | Editor, uploads, management screens |
| Server API | `src/pages/api/` | Validation, authorization, upload signing |
| Shared logic | `src/lib/` | Supabase clients, permissions, validation, SEO helpers |
| Design system | `src/styles/tokens.css` | All colors, fonts, spacing — single source of truth |
| Database | `supabase/migrations/` | Version-controlled SQL schema and RLS policies |

## Key design decisions

1. **SSR by default, static where possible.** `output: 'server'` on Cloudflare
   Workers; individual pages marked prerendered when their content permits.
2. **Scheduled publishing without cron.** Any article with
   `status = 'published' AND published_at <= now()` is publicly visible. No
   background job is needed; the database policy itself prevents early leaks.
3. **Invitation links without SMTP (v1).** The dashboard generates a secure,
   single-use, expiring link that the owner copies and sends by any channel.
   SMTP email delivery is an optional documented upgrade.
4. **Security in depth.** UI hides what users should not do, server endpoints
   re-check permissions, and PostgreSQL Row Level Security is the final wall.

## SEO layer (Phase 5)

All SEO machinery lives in `src/lib/seo.ts`; `PublicLayout.astro` renders it
on every public page.

| Feature | Endpoint / mechanism | Notes |
| --- | --- | --- |
| Sitemap | `GET /sitemap.xml` | Dynamic — static pages + topics + authors + every published article, with `lastmod` from `updated_at`. |
| RSS feed | `GET /rss.xml` | RSS 2.0, latest 20 articles, `<atom:link rel="self">`, 1 h cache. |
| robots.txt | `GET /robots.txt` | Allows public pages, disallows `/studio` and `/api/`, points to the sitemap. |
| Canonical URL | `<link rel="canonical">` + `og:url` | Every page, via `PublicLayout`'s `canonicalPath` prop. |
| Open Graph / Twitter | meta tags in `PublicLayout` | `og:image` is deferred until the media library (Phase 8) supplies real images. |
| JSON-LD | `<script type="application/ld+json">` | Organization on every page; WebSite + SearchAction on home; NewsArticle/BlogPosting + BreadcrumbList on articles; Person on author pages. |

The canonical origin resolves in this order: `PUBLIC_SITE_URL` env var →
`site` in `astro.config.mjs` (ignored while it is a placeholder) →
`http://localhost:4321`. Set `PUBLIC_SITE_URL` to the production domain in
Cloudflare when Phase 6 (deployment) lands.
