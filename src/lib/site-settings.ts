import { getSupabaseServerClient } from './supabase/server';
import { SITE_NAME } from './seo';

/**
 * Site settings — the publication's editable identity.
 *
 * Stored in `site_settings` under the key `'site'` (JSONB, seeded by
 * migration 0004) and edited from /studio/settings (owner only, RLS
 * enforced). Everything public falls back to these defaults when
 * Supabase is not configured (fresh clone, CI) so the site always renders.
 */

export interface SiteSocial {
  label: string;
  url: string;
}

export interface SiteSettings {
  name: string;
  tagline: string;
  description: string;
  socials: SiteSocial[];
}

/** The hard-coded identity — also the fallback for every public page. */
export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  name: SITE_NAME,
  tagline: 'A blogging and news channel',
  description:
    'A blogging and news channel — stories you will actually want to talk about.',
  socials: [],
};

export const DEFAULT_SOCIAL_SLOTS = ['X / Twitter', 'Instagram', 'YouTube', 'LinkedIn'] as const;

function coerceSettings(value: unknown): SiteSettings | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const socials = Array.isArray(raw.socials)
    ? raw.socials
        .map((s) => s as { label?: unknown; url?: unknown })
        .filter(
          (s): s is { label: string; url: string } =>
            typeof s.label === 'string' &&
            s.label.length > 0 &&
            typeof s.url === 'string' &&
            /^https:\/\//.test(s.url),
        )
        .slice(0, 8)
        .map((s) => ({ label: s.label.slice(0, 40), url: s.url.slice(0, 300) }))
    : [];

  return {
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 60) : SITE_NAME,
    tagline: typeof raw.tagline === 'string' ? raw.tagline.slice(0, 120) : '',
    description:
      typeof raw.description === 'string' && raw.description.trim()
        ? raw.description.slice(0, 300)
        : DEFAULT_SITE_SETTINGS.description,
    socials,
  };
}

/**
 * Reads the site identity. Never throws: any failure (not configured,
 * database hiccup, malformed row) quietly falls back to the defaults so a
 * settings problem can never take the public site down.
 */
export async function getSiteSettings(): Promise<SiteSettings> {
  try {
    const supabase = getSupabaseServerClient();
    const { data } = await supabase
      .from('site_settings')
      .select('value')
      .eq('key', 'site')
      .maybeSingle();
    return coerceSettings(data?.value) ?? DEFAULT_SITE_SETTINGS;
  } catch {
    return DEFAULT_SITE_SETTINGS;
  }
}
