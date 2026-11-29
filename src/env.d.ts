/// <reference types="astro/client" />

// Minimal ambient types for Cloudflare's runtime module. Wrangler exposes
// bindings, vars, and secrets through this import; values are plain strings.
declare module 'cloudflare:workers' {
  export const env: Record<string, string | undefined>;
}
