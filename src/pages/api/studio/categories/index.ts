import type { APIRoute } from 'astro';
import { json } from '../../../../lib/studio-articles';
import { slugify, isValidSlug } from '../../../../lib/slug';

/**
 * GET  /api/studio/categories — list every category with its article count.
 * POST /api/studio/categories — create a category (editors and owner only;
 *      RLS enforces the same rule at the database level).
 */

const isDuplicate = (message: string) => /duplicate key|unique constraint/i.test(message);

export const GET: APIRoute = async ({ locals }) => {
  if (!locals.supabase || !locals.profile) return json({ error: 'Authentication required' }, 401);
  if (locals.profile.role === 'author') return json({ error: 'Editors only' }, 403);

  const { data, error } = await locals.supabase
    .from('categories')
    .select('id, name, slug, description, seo_title, seo_description, display_order, is_active, articles(count)')
    .order('display_order')
    .order('name')
    .limit(200);

  if (error) return json({ error: error.message }, 500);
  return json({ categories: data ?? [] });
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
  const description = String(body.description ?? '').trim();

  if (name.length < 1 || name.length > 60) {
    return json({ error: 'Name must be 1–60 characters' }, 400);
  }
  if (!isValidSlug(slug)) {
    return json({ error: 'Slug must be 1–60 characters: lowercase letters, digits, dashes' }, 400);
  }
  if (description.length > 500) return json({ error: 'Description is too long (max 500)' }, 400);

  const { data, error } = await locals.supabase
    .from('categories')
    .insert({ name, slug, description })
    .select('id, name, slug')
    .maybeSingle();

  if (error) {
    if (isDuplicate(error.message)) {
      return json({ error: `A category with the slug “${slug}” already exists` }, 409);
    }
    return json({ error: error.message }, 500);
  }

  await locals.supabase.rpc('write_audit_log', {
    p_action: 'category.created',
    p_entity_type: 'category',
    p_entity_id: data?.id ?? null,
    p_details: { name, slug },
  });

  return json({ category: data }, 201);
};
