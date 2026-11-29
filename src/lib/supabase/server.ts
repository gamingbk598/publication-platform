import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env as workersEnv } from 'cloudflare:workers';

/**
 * Server-only Supabase clients.
 *
 * - getSupabaseServerClient(accessToken): acts as the signed-in user. Row
 *   Level Security applies. This is the default for all dashboard actions.
 * - getSupabaseAdminClient(): bypasses RLS. Reserved for a small, explicit
 *   list of operations (invitation token verification, user role updates,
 *   audit writes). Never expose this client or its key to the browser.
 */

/**
 * Reads a server-only secret at RUNTIME, not build time.
 *
 * On Cloudflare Workers, secrets set via `wrangler secret put` (or vars in
 * wrangler.jsonc) are exposed through the `cloudflare:workers` module. This
 * works in `astro dev` too, because this adapter runs the dev server inside
 * workerd. The import.meta.env fallback covers non-Workers environments where
 * the value is present as a plain environment variable.
 */
function getRuntimeSecret(name: string): string | undefined {
  const fromWorkers = (workersEnv as Record<string, string | undefined>)[name];
  if (typeof fromWorkers === 'string' && fromWorkers.length > 0) {
    return fromWorkers;
  }
  const fromEnv = (import.meta.env as Record<string, string | undefined>)[name];
  return typeof fromEnv === 'string' && fromEnv.length > 0 ? fromEnv : undefined;
}

export function getSupabaseServerClient(accessToken?: string): SupabaseClient {
  const url = import.meta.env.PUBLIC_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY as string | undefined;

  if (!url || !anonKey) {
    throw new Error('Supabase is not configured. See docs/ENVIRONMENT.md.');
  }

  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: accessToken
      ? { headers: { Authorization: `Bearer ${accessToken}` } }
      : undefined,
  });
}

export function getSupabaseAdminClient(): SupabaseClient {
  const url = import.meta.env.PUBLIC_SUPABASE_URL as string | undefined;
  const serviceKey = getRuntimeSecret('SUPABASE_SERVICE_ROLE_KEY');

  if (!url || !serviceKey) {
    throw new Error(
      'Admin client requires SUPABASE_SERVICE_ROLE_KEY. Set it as a Cloudflare secret — never in client code.',
    );
  }

  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
