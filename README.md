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
| Monetization | Google AdSense — fully integrated, settings-driven; off until the publisher ID is pasted in /studio/settings |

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
| 9 | Monetization — AdSense | Done — settings-driven integration; goes live the moment the owner pastes their publisher ID (see below) |

### Remaining roadmap

| Item | Status |
| --- | --- |
| ~~Google Search Console verification~~ | **Verified** — ownership confirmed in GSC via the meta tag in the site head |
| AdSense application | Apply at adsense.google.com once the site has real content; approval requires a few genuine published articles |
| AdSense activation | One paste in /studio/settings → Monetization — no deploy needed |
| Reader comments | Deferred by design — table spec exists, not built until the owner opts in |
| SMTP for invitation emails | Optional upgrade — v1 uses copy-paste invitation links |
| Cron trigger to flip scheduled status in real time | Optional upgrade — scheduled articles already go live automatically at their timestamp |

## AdSense — how it works (Phase 9, delivered)

The integration is **fully settings-driven** — nothing is hard-coded and the site
stays 100% ad-free until the owner turns it on from the studio:

1. **Before approval** — no ad code at all is emitted: no loader script, no
   `<ins>` units, no third-party request. Page behaviour and layout are
   identical to a site without ads.
2. **After approval** — open **/studio/settings → Monetization** and paste the
   publisher ID (`ca-pub-…`, from AdSense → Account → Settings). Optionally
   create a Display ad unit and paste its numeric ID in the second field for the
   after-article slot. Turn on **Auto ads** in the AdSense UI for Google-placed
   units as well.
3. **Instantly** — the AdSense loader is emitted in every public page head, the
   after-body unit renders on article pages (if a slot ID was given), and
   `/ads.txt` serves the correct authorized-seller line automatically
   (`google.com, pub-…, DIRECT, f08c47fec0942fa0`). All of it re-reads the
   settings on every request — HTML within ~5 minutes (edge cache), ads.txt
   within 10 minutes.
4. **To turn ads off again** — clear the fields and save. Everything above
   disappears; no deploy, no code change.

Validation happens in three places (form, API, render fallback) with the same
rules: publisher IDs matching `ca-pub-\d{10,20}` (a `pub-…` paste is normalized),
ad-unit IDs being plain numbers. An invalid value safely degrades to "ads off",
never to a broken page.

The Phase 9 `ad_slots` database table (migrations 0001/0004, all rows disabled)
was the original per-placement sketch; the settings-driven approach above
supersedes it. The table stays in place, unused, reserved for a future
per-placement UI.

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
