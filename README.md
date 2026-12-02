# Did You Hear? — Digital Editorial & News Platform

A modern, multi-author digital publication platform: a public magazine-style website
plus a private editorial CMS (`/studio`), built entirely on free-tier infrastructure.

**Live:** https://publication-platform.did-you-hear.workers.dev

> This README is a living progress document — it is updated at the end of every
> phase, and it also tracks features that were added **beyond the original plan**
> (see "Features added beyond the original plan" below).

## Stack

| Layer | Technology |
| --- | --- |
| Frontend | Astro, React (islands), TypeScript, Tailwind CSS v4 |
| Hosting | Cloudflare Workers (SSR) + CDN static assets |
| Database / Auth | Supabase PostgreSQL + Supabase Auth + Row Level Security |
| Media storage | Supabase Storage (public `media` bucket, free tier — see docs/MEDIA.md) |
| Analytics | First-party, cookie-light event pipeline in Supabase (migration 0008) |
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

### Remaining roadmap

| Item | Status |
| --- | --- |
| Google Search Console verification | Pending (needs the owner's Google account) |
| AdSense activation | Held until Google approves the application |
| Reader comments | Deferred by design — table spec exists, not built until the owner opts in |
| SMTP for invitation emails | Optional upgrade — v1 uses copy-paste invitation links |
| Cron trigger to flip scheduled status in real time | Optional upgrade — scheduled articles already go live automatically at their timestamp |

## Features added beyond the original plan

These were requested after the original roadmap was approved and are not part
of phases 0–9 above:

| Feature | What it does | Where |
| --- | --- | --- |
| **Reader opinion polls** (migration 0007) | Anonymous polls attached to articles, one vote per reader (unique voter token wall), live percentage bars below the article body, poll builder in the studio editor with vote-preserving edits | `polls`, `poll_options`, `poll_votes` tables; `/api/polls/*`; `ArticlePoll.tsx`; poll card in `ArticleEditor.tsx` |
| **First-party website analytics** (migration 0008) | Anonymous tracker on public pages (view + engagement beacons: dwell time, deepest scroll), collect endpoint deriving country, device, browser and OS server-side, salt-hashed visitor/session ids (no PII), and a studio analytics dashboard: overview stats, day/week/month trends, traffic sources, audience panels, per-article report and CSV export. Storage stays tiny: ~200 B/event, 120-day automatic retention, aggregated via SQL RPCs | `analytics_events` table + `analytics_*` RPCs; `/api/analytics/collect`; `/api/studio/analytics`; `AnalyticsDashboard.tsx` at `/studio/analytics`. **Live and verified end-to-end** — three post-launch bugs fixed along the way: illegal nested aggregates in `analytics_series` (Postgres forbids aggregates inside another aggregate's arguments), a `.catch()` call on a supabase-js builder (they are thenables, not native Promises), and generic error messages that masked the real cause |

## Commands

- `npm run dev` — local development server (http://localhost:4321)
- `npm run build` — production build (output in `dist/`)
- `npm run preview` — preview the production build locally
- `npm run deploy` — build and deploy with Wrangler (requires Cloudflare login)

## Deployment reminder

`wrangler deploy` uploads the **existing `dist/`** — it never rebuilds. The correct
loop after pulling new code is always:

```powershell
git pull
npm install
npm run build
npx wrangler deploy
```

## Documentation

See the `docs/` folder: SETUP, ARCHITECTURE, ENVIRONMENT, DATABASE, SECURITY,
MEDIA, PERFORMANCE, DEPLOYMENT, BACKUP, CONTRIBUTING.
