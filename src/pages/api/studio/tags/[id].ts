import type { APIRoute } from 'astro';
import { json } from '../../../../lib/studio-articles';
import { slugify, isValidSlug } from '../../../../lib/slug';

/**
 * PATCH  /api/studio/tags/[id] — rename a tag. The slug is regenerated so
 *        topic URLs always match the visible name; articles keep their link
 *        to the tag through the join table.
 * DELETE /api/studio/tags/[id] — remove a tag. It is detached from every
 *        article (join rows cascade); no article text is touched.
 */

const isDuplicate = (message: string) => /duplicate key|unique constraint/i.test(message);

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
    .update({ name, slug })
    .eq('id', id)
    .select('id, name, slug')
    .maybeSingle();

  if (error) {
    if (isDuplicate(error.message)) return json({ error: 'Another tag already uses that name' }, 409);
    return json({ error: error.message }, 500);
  }
  if (!data) return json({ error: 'Tag not found' }, 404);

  await locals.supabase.rpc('write_audit_log', {
    p_action: 'tag.updated',
    p_entity_type: 'tag',
    p_entity_id: id,
    p_details: { name, slug },
  });

  return json({ tag: data });
};

export const DELETE: APIRoute = async ({ locals, params }) => {
  if (!locals.supabase || !locals.profile) return json({ error: 'Authentication required' }, 401);
  if (locals.profile.role === 'author') return json({ error: 'Editors only' }, 403);
  const id = params.id!;

  const { data: existing } = await locals.supabase
    .from('tags')
    .select('id, name, article_tags(count)')
    .eq('id', id)
    .maybeSingle();

  if (!existing) return json({ error: 'Tag not found' }, 404);

  const { error } = await locals.supabase.from('tags').delete().eq('id', id);
  if (error) return json({ error: error.message }, 500);

  await locals.supabase.rpc('write_audit_log', {
    p_action: 'tag.deleted',
    p_entity_type: 'tag',
    p_entity_id: id,
    p_details: { name: existing.name },
  });

  return json({ ok: true });
};
