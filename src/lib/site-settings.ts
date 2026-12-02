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
  /** Google AdSense publisher ID ("ca-pub-…"). Empty = ads disabled. */
  adsenseClient: string;
  /** AdSense ad-unit ID for the article page slot. Empty = no manual unit. */
  adsenseArticleSlot: string;
}

const ADSENSE_CLIENT_RE = /^ca-pub-\d{10,20}$/;
const ADSENSE_SLOT_RE = /^\d{5,20}$/;

/** Normalizes a stored publisher ID ("ca-pub-…", "pub-…", "1234…") or ''. */
function coerceAdsenseClient(value: unknown): string {
  if (typeof value !== 'string') return '';
  const id = value.trim();
  const normalized = id.startsWith('ca-pub-') ? id : id.startsWith('pub-') ? `ca-${id}` : '';
  return ADSENSE_CLIENT_RE.test(normalized) ? normalized : '';
}

/** A stored ad-unit slot ID is a plain number string, or ''. */
function coerceAdsenseSlot(value: unknown): string {
  if (typeof value !== 'string') return '';
  const id = value.trim();
  return ADSENSE_SLOT_RE.test(id) ? id : '';
}

/** The hard-coded identity — also the fallback for every public page. */
export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  name: SITE_NAME,
  tagline: 'A blogging and news channel',
  description:
    'A blogging and news channel — stories you will actually want to talk about.',
  socials: [],
  adsenseClient: '',
  adsenseArticleSlot: '',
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
    adsenseClient: coerceAdsenseClient(raw.adsenseClient),
    adsenseArticleSlot: coerceAdsenseSlot(raw.adsenseArticleSlot),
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
