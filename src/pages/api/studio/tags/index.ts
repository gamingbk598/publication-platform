import type { APIRoute } from 'astro';
import { json } from '../../../../lib/studio-articles';
import { slugify, isValidSlug } from '../../../../lib/slug';

/**
 * GET  /api/studio/tags — list every tag with its usage count.
 * POST /api/studio/tags — create a tag (editors and owner only; authors
 *      attach existing tags in the article editor but never create them).
 */

const isDuplicate = (message: string) => /duplicate key|unique constraint/i.test(message);

export const GET: APIRoute = async ({ locals }) => {
  if (!locals.supabase || !locals.profile) return json({ error: 'Authentication required' }, 401);
  if (locals.profile.role === 'author') return json({ error: 'Editors only' }, 403);

  const { data, error } = await locals.supabase
    .from('tags')
    .select('id, name, slug, article_tags(count)')
    .order('name')
    .limit(500);

  if (error) return json({ error: error.message }, 500);
  return json({ tags: data ?? [] });
};

export const POST: APIRoute = async ({ request, locals }) => {
  if (!locals.supabase || !locals.profile) return json({ error: 'Authentication required' }, 401);
  if (locals.profile.role === 'author') return json({ error: 'Editors only' }, 403);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const name = String(body.name ?? '').trim();
  const slug = String(body.slug ?? '').trim() || slugify(name);

  if (name.length < 1 || name.length > 40) {
    return json({ error: 'Tag must be 1–40 characters' }, 400);
  }
  if (!isValidSlug(slug)) {
    return json({ error: 'Tag name must produce a valid slug (lowercase letters, digits, dashes)' }, 400);
  }

  const { data, error } = await locals.supabase
    .from('tags')
    .insert({ name, slug })
    .select('id, name, slug')
    .maybeSingle();

  if (error) {
    if (isDuplicate(error.message)) {
      return json({ error: 'That tag already exists' }, 409);
    }
    return json({ error: error.message }, 500);
  }

  await locals.supabase.rpc('write_audit_log', {
    p_action: 'tag.created',
    p_entity_type: 'tag',
    p_entity_id: data?.id ?? null,
    p_details: { name, slug },
  });

  return json({ tag: data }, 201);
};
