import type { APIRoute } from 'astro';
import { json } from '../../../../lib/studio-articles';
import { getSupabaseAdminClient } from '../../../../lib/supabase/server';

/**
 * PATCH  /api/studio/media/[id] — edit alt text / caption. The uploader can
 *        always edit their own images; editors and the owner can edit any.
 * DELETE /api/studio/media/[id] — editors and owner only (mirrors the RLS
 *        delete policy). Removes both the database row AND the underlying
 *        storage object, so nothing orphans in the bucket.
 *
 * The storage object can only be reached through the admin client (the
 * bucket is private to uploads), so this endpoint performs the ownership /
 * role check itself before acting — same rule RLS applies to table rows.
 */

export const PATCH: APIRoute = async ({ request, locals, params }) => {
  if (!locals.supabase || !locals.profile) return json({ error: 'Authentication required' }, 401);
  const profile = locals.profile;
  const id = params.id!;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const update: Record<string, unknown> = {};
  if (body.altText !== undefined) {
    const altText = String(body.altText).trim();
    if (altText.length > 500) return json({ error: 'Alt text is too long (max 500)' }, 400);
    update.alt_text = altText;
  }
  if (body.caption !== undefined) {
    const caption = String(body.caption).trim();
    if (caption.length > 300) return json({ error: 'Caption is too long (max 300)' }, 400);
    update.caption = caption;
  }
  if (Object.keys(update).length === 0) return json({ error: 'Nothing to update' }, 400);

  const { data: row } = await locals.supabase
    .from('media')
    .select('id, uploaded_by, alt_text, caption')
    .eq('id', id)
    .maybeSingle();

  if (!row) return json({ error: 'Image not found' }, 404);

  const isOwnerOfRow = row.uploaded_by === profile.id;
  const isEditor = profile.role === 'owner' || profile.role === 'editor';
  if (!isOwnerOfRow && !isEditor) return json({ error: 'You can only edit your own images' }, 403);

  const { data, error } = await locals.supabase
    .from('media')
    .update(update)
    .eq('id', id)
    .select('id, alt_text, caption')
    .maybeSingle();

  if (error || !data) return json({ error: error?.message ?? 'Update failed' }, 500);

  await locals.supabase.rpc('write_audit_log', {
    p_action: 'media.updated',
    p_entity_type: 'media',
    p_entity_id: id,
    p_details: update,
  });

  return json({ media: data });
};

export const DELETE: APIRoute = async ({ locals, params }) => {
  if (!locals.supabase || !locals.profile) return json({ error: 'Authentication required' }, 401);
  const profile = locals.profile;
  if (profile.role === 'author') return json({ error: 'Editors only' }, 403);
  const id = params.id!;

  // First fetch the row under the caller's own session — RLS hides what they
  // may not see, and the media delete policy allows editors+.
  //
  // articles → media has TWO foreign keys (featured_image_id and
  // social_image_id), so a bare `articles(count)` embed is ambiguous and
  // PostgREST rejects the whole query — which used to make every delete
  // fail with a misleading "Image not found". Both embeds need the explicit
  // FK constraint name.
  const { data: row } = await locals.supabase
    .from('media')
    .select(
      `id, object_key, file_name,
       hero_articles:articles!articles_featured_image_id_fkey(count),
       social_articles:articles!articles_social_image_id_fkey(count)`,
    )
    .eq('id', id)
    .maybeSingle();

  if (!row) return json({ error: 'Image not found' }, 404);

  const countOf = (v: unknown) =>
    Array.isArray(v) ? ((v as { count: number }[])[0]?.count ?? 0) : 0;
  const inUse = countOf(row.hero_articles) > 0 || countOf(row.social_articles) > 0;
  if (inUse) {
    return json(
      {
        error:
          'This image is set as the hero or social-share image of at least one article. Remove it there first.',
      },
      409,
    );
  }

  // Delete the table row via the session client (RLS-checked), then the
  // storage object via the admin client — the bucket is admin-writable only.
  const { error: deleteError } = await locals.supabase.from('media').delete().eq('id', id);
  if (deleteError) return json({ error: deleteError.message }, 500);

  let admin;
  try {
    admin = getSupabaseAdminClient();
  } catch {
    // Row is gone; the orphaned object is harmless but noted for housekeeping.
    console.warn(`[media] row ${id} deleted, but admin client unavailable to remove ${row.object_key}`);
  }
  if (admin) {
    const { error: storageError } = await admin.storage.from('media').remove([row.object_key]);
    if (storageError) {
      console.warn(`[media] table row deleted, storage removal failed: ${storageError.message}`);
    }
  }

  await locals.supabase.rpc('write_audit_log', {
    p_action: 'media.deleted',
    p_entity_type: 'media',
    p_entity_id: id,
    p_details: { file_name: row.file_name },
  });

  return json({ ok: true });
};
