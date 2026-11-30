# Did You Hear? — Digital Editorial & News Platform

A modern, multi-author digital publication platform: a public magazine-style website
plus a private editorial CMS (`/studio`), built entirely on free-tier infrastructure.

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | Astro, React (islands), TypeScript, Tailwind CSS v4 |
| Hosting | Cloudflare Workers (SSR) + CDN static assets |
| Database / Auth | Supabase PostgreSQL + Supabase Auth + Row Level Security |
| Media storage | Supabase Storage (public `media` bucket, free tier — see docs/MEDIA.md) |
| Monetization | Google AdSense — ad slots prepared, disabled until approval |

## Project status (phased development)

| Phase | Deliverable | Status |
| --- | --- | --- |
| 0 | Technical implementation plan | Done |
| 1 | Project foundation | Done |
| 2 | Public website design | Done |
| 3 | Database and authentication — schema, RLS, live Supabase connection | Done |
| 4 | Studio CMS — login, sessions, invite-only team, roles | Done |
| 5 | Editorial system — block editor, drafts, review workflow, publishing, SEO layer | Done |
| 6 | Production deployment on Cloudflare Workers | Done |
| 7 | Performance — browser/edge/asset caching layers | Done |
| 8 | Media library — uploads to Supabase Storage, alt/caption, categories & tags, site settings, audit log | Done |
| 9 | Monetization — AdSense | Prepared: ad slots exist in the database, disabled until Google approval |
| + | Reader opinion polls — anonymous, one vote per reader, live percentages below the article body (migration 0007) | Done |

## Commands

- `npm run dev` — local development server (http://localhost:4321)
- `npm run build` — production build (output in `dist/`)
- `npm run preview` — preview the production build locally
- `npm run deploy` — build and deploy with Wrangler (requires Cloudflare login)

## Documentation

See the `docs/` folder: SETUP, ARCHITECTURE, ENVIRONMENT, DATABASE, SECURITY,
MEDIA, PERFORMANCE, DEPLOYMENT, BACKUP, CONTRIBUTING.
