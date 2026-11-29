# Deployment

**Status:** Phase 6 — Cloudflare Workers deploy path implemented and verified.

Deployment model: build and deploy from your machine with `npm run deploy`
(`astro build` + `wrangler deploy`). Zero cost on the Workers free plan.

## How it works

- `@astrojs/cloudflare` builds the SSR app into `dist/server/` (a Worker) plus
  static assets in `dist/client/`, and generates a ready-to-use
  `dist/server/wrangler.json`.
- Running `wrangler deploy` from the project root automatically picks up that
  generated config — no `main` needed in the project's own `wrangler.jsonc`.
- A `SESSION` KV namespace is required by the adapter. Wrangler's resource
  bootstrap provisions it on first deploy; confirm the prompt with `y`.
- Environment variables:
  - `PUBLIC_SUPABASE_URL`, `PUBLIC_SUPABASE_ANON_KEY`, `PUBLIC_SITE_URL` —
    inlined into the bundle at **build** time. They must be present in `.env`
    (or your shell) whenever you run `npm run deploy`.
  - `SUPABASE_SERVICE_ROLE_KEY` — a runtime **secret**, set once with
    `wrangler secret put` and never committed. The admin client reads it from
    the Workers runtime via `cloudflare:workers`; in `astro dev` the value in
    `.env` is used.

## First deploy (one time)

```bash
# 1. Log in to Cloudflare (opens a browser window)
npx wrangler login

# 2. Deploy (auto-creates the KV namespace on first run — answer y)
npm run deploy
```

The command prints the live URL at the end, e.g.
`https://publication-platform.<your-subdomain>.workers.dev`. Open it and check
the home page, an article page, and `/sitemap.xml`.

## Set the admin secret (one time)

```bash
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
# paste the service_role key from Supabase → Project Settings → API
```

Secrets apply immediately; no redeploy needed. Without this, the studio still
works for signed-in users, but invitation-link verification and role updates
will fail with a clear error.

## Point SEO URLs at the real domain

`sitemap.xml`, `rss.xml`, canonical tags, and JSON-LD all derive from
`PUBLIC_SITE_URL`. After the first deploy:

1. In `.env`, set `PUBLIC_SITE_URL=https://publication-platform.<subdomain>.workers.dev`
2. In `astro.config.mjs`, set `site:` to the same URL (used as fallback).
3. Run `npm run deploy` again.

## Custom domain (optional)

Workers Custom Domains require the domain's DNS to be on Cloudflare (free
plan): Dashboard → your domain → add the site, then Workers & Pages →
publication-platform → Settings → Domains & Routes → Add → Custom Domain.
Afterwards update `PUBLIC_SITE_URL` / `site` to `https://yourdomain.com` and
redeploy. SSL certificates are provisioned automatically.

## Free-plan limits (current, check Cloudflare pricing page for updates)

- 100,000 requests/day — far beyond expected traffic for a new publication.
- Workers build time and KV operations also have generous free allowances.

## Redeploying

Any time you pull new code or edit `.env` public values:

```bash
npm run deploy
```

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `wrangler login` opens a browser that never finishes | Run `npx wrangler login --browser=false` and open the printed URL manually |
| Deploy fails with auth error | `npx wrangler whoami`; re-run `npx wrangler login` |
| Site loads but data is empty on the live URL | Public Supabase vars were missing at build time — check `.env`, then redeploy |
| Invitation accept returns "Admin client requires…" | Run `npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY` |
| Old content after redeploying | Astro pages are SSR; if you later add prerendering, append `?cachebust` or clear the cache |
