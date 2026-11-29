// @ts-check
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import cloudflare from '@astrojs/cloudflare';
import tailwindcss from '@tailwindcss/vite';

// Cloudflare recommends Workers for new Astro deployments.
// `output: 'server'` keeps every page dynamic (multi-author content changes
// without rebuilds); Phase 7 adds an edge cache for public pages and marks
// truly static pages (404) as prerendered.
export default defineConfig({
  output: 'server',
  // The real workers.dev URL assigned at first deploy (Phase 6).
  site: 'https://publication-platform.did-you-hear.workers.dev',
  adapter: cloudflare({
    imageService: 'passthrough',
  }),
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
  },
});
