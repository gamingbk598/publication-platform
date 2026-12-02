import type { APIRoute } from 'astro';
import { json } from '../../../lib/studio-articles';
import {
  DEFAULT_SITE_SETTINGS,
  type SiteSettings,
} from '../../../lib/site-settings';

/** Shared AdSense validators (same rules as the public site-settings lib). */
const ADSENSE_CLIENT_RE = /^ca-pub-\d{10,20}$/;
const ADSENSE_SLOT_RE = /^\d{5,20}$/;

function sanitizeAdsenseClient(value: unknown): string {
  if (typeof value !== 'string') return '';
  const id = value.trim();
  const normalized = id.startsWith('ca-pub-')
    ? id
    : id.startsWith('pub-')
      ? `ca-${id}`
      : '';
  return ADSENSE_CLIENT_RE.test(normalized) ? normalized : '';
}

function sanitizeAdsenseSlot(value: unknown): string {
  if (typeof value !== 'string') return '';
  const id = value.trim();
  return ADSENSE_SLOT_RE.test(id) ? id : '';
}

/**
 * GET   /api/studio/settings — read the current site identity.
 * PATCH /api/studio/settings — update it (owner only — the same rule RLS
 *        enforces on site_settings). Values live as JSONB under key 'site'
 *        and power the public header, footer and meta tags with safe
 *        fallbacks to the hard-coded defaults.
 */

function sanitize(value: unknown): SiteSettings | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name.length < 1 || name.length > 60) return null;

  const socials = Array.isArray(raw.socials)
    ? (raw.socials as Record<string, unknown>[])
        .map((s) => ({
          label: typeof s?.label === 'string' ? s.label.trim().slice(0, 40) : '',
          url: typeof s?.url === 'string' ? s.url.trim() : '',
        }))
        .filter((s) => s.label && /^https:\/\/.{3,300}$/.test(s.url))
        .slice(0, 8)
    : [];

  return {
    name,
    tagline: typeof raw.tagline === 'string' ? raw.tagline.trim().slice(0, 120) : '',
    description:
      typeof raw.description === 'string' ? raw.description.trim().slice(0, 300) : '',
    socials,
    adsenseClient: sanitizeAdsenseClient(raw.adsenseClient),
    adsenseArticleSlot: sanitizeAdsenseSlot(raw.adsenseArticleSlot),
  };
}

export const GET: APIRoute = async ({ locals }) => {
  if (!locals.supabase || !locals.profile) return json({ error: 'Authentication required' }, 401);

  const { data } = await locals.supabase
    .from('site_settings')
    .select('value')
    .eq('key', 'site')
    .maybeSingle();

  return json({ site: data?.value ?? DEFAULT_SITE_SETTINGS });
};

export const PATCH: APIRoute = async ({ request, locals }) => {
  if (!locals.supabase || !locals.profile) return json({ error: 'Authentication required' }, 401);
  if (locals.profile.role !== 'owner') {
    return json({ error: 'Only the owner can change site settings' }, 403);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const site = sanitize(body.site);
  if (!site) {
    return json({ error: 'Site name must be 1–60 characters' }, 400);
  }

  const { error } = await locals.supabase
    .from('site_settings')
    .upsert({ key: 'site', value: site }, { onConflict: 'key' });

  if (error) return json({ error: error.message }, 500);

  await locals.supabase.rpc('write_audit_log', {
    p_action: 'settings.updated',
    p_entity_type: 'site_settings',
    p_entity_id: 'site',
    p_details: { name: site.name },
  });

  return json({ site });
};
