import type { APIRoute } from 'astro';
import { json } from '../../../../lib/studio-articles';
import { slugify, isValidSlug } from '../../../../lib/slug';

/**
 * PATCH  /api/studio/categories/[id] — rename / reorder / deactivate / SEO.
 * DELETE /api/studio/categories/[id] — remove a category. Articles in it
 *        are kept (their category is simply cleared, per the FK's
 *        ON DELETE SET NULL) so nothing is ever orphaned or lost.
 */

const isDuplicate = (message: string) => /duplicate key|unique constraint/i.test(message);
const isInt = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 999;

export const PATCH: APIRoute = async ({ request, locals, params }) => {
  if (!locals.supabase || !locals.profile) return json({ error: 'Authentication required' }, 401);
  if (locals.profile.role === 'author') return json({ error: 'Editors only' }, 403);
  const id = params.id!;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const update: Record<string, unknown> = {};
  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (name.length < 1 || name.length > 60) return json({ error: 'Name must be 1–60 characters' }, 400);
    update.name = name;
  }
  if (body.slug !== undefined) {
    const slug = String(body.slug).trim() || slugify(String(body.name ?? ''));
    if (!isValidSlug(slug)) return json({ error: 'Slug must be 1–60 characters: lowercase letters, digits, dashes' }, 400);
    update.slug = slug;
  }
  if (body.description !== undefined) {
    const description = String(body.description).trim();
    if (description.length > 500) return json({ error: 'Description is too long (max 500)' }, 400);
    update.description = description;
  }
  if (body.seo_title !== undefined) {
    const seoTitle = String(body.seo_title).trim();
    if (seoTitle.length > 100) return json({ error: 'SEO title is too long (max 100)' }, 400);
    update.seo_title = seoTitle || null;
  }
  if (body.seo_description !== undefined) {
    const seoDescription = String(body.seo_description).trim();
    if (seoDescription.length > 200) return json({ error: 'SEO description is too long (max 200)' }, 400);
    update.seo_description = seoDescription || null;
  }
  if (body.display_order !== undefined) {
    if (!isInt(body.display_order)) return json({ error: 'Display order must be 0–999' }, 400);
    update.display_order = body.display_order;
  }
  if (body.is_active !== undefined) {
    update.is_active = Boolean(body.is_active);
  }
  if (Object.keys(update).length === 0) return json({ error: 'Nothing to update' }, 400);

  const { data, error } = await locals.supabase
    .from('categories')
    .update(update)
    .eq('id', id)
    .select('id, name, slug')
    .maybeSingle();

  if (error) {
    if (isDuplicate(error.message)) return json({ error: 'Another category already uses that slug' }, 409);
    return json({ error: error.message }, 500);
  }
  if (!data) return json({ error: 'Category not found' }, 404);

  await locals.supabase.rpc('write_audit_log', {
    p_action: 'category.updated',
    p_entity_type: 'category',
    p_entity_id: id,
    p_details: update,
  });

  return json({ category: data });
};

export const DELETE: APIRoute = async ({ locals, params }) => {
  if (!locals.supabase || !locals.profile) return json({ error: 'Authentication required' }, 401);
  if (locals.profile.role === 'author') return json({ error: 'Editors only' }, 403);
  const id = params.id!;

  const { data: existing } = await locals.supabase
    .from('categories')
    .select('id, name, articles(count)')
    .eq('id', id)
    .maybeSingle();

  if (!existing) return json({ error: 'Category not found' }, 404);

  const { error } = await locals.supabase.from('categories').delete().eq('id', id);
  if (error) return json({ error: error.message }, 500);

  await locals.supabase.rpc('write_audit_log', {
    p_action: 'category.deleted',
    p_entity_type: 'category',
    p_entity_id: id,
    p_details: { name: existing.name },
  });

  return json({ ok: true });
};
