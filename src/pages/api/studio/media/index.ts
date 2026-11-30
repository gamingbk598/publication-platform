import type { APIRoute } from 'astro';
import { json } from '../../../../lib/studio-articles';
import { getSupabaseAdminClient } from '../../../../lib/supabase/server';

/**
 * POST /api/studio/media — upload an image to the media library.
 *
 * Multipart form body:
 *   file     — the image (jpeg/png/webp/gif/avif, max 10 MB)
 *   altText  — alt text for accessibility (optional, max 500 chars)
 *
 * Flow:
 *   1. The studio middleware has already authenticated the caller
 *      (any active profile may upload — same policy as "authors upload
 *      media" in 0003_rls.sql).
 *   2. The file goes into the public Supabase Storage bucket `media`
 *      (created by migration 0006). The service-role admin client performs
 *      the upload, so no bucket write policies are needed — this endpoint
 *      is the single gate.
 *   3. A metadata row is written to public.media; its `uploaded_by` records
 *      who uploaded it. The insert runs under the admin client, which is
 *      acceptable because the endpoint itself is behind authentication.
 *
 * Storage note: object keys start with the uploader's profile id, so files
 * are namespaced per author (handy for housekeeping / a future migration
 * to R2, where the same key layout maps 1:1 to object keys).
 */

const MAX_BYTES = 10_485_760; // 10 MB — matches public.media.size_bytes and the bucket limit

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);

/**
 * GET /api/studio/media — browse the media library.
 * Query params: q (search in filename / alt text), limit (default 48),
 * offset (pagination cursor). Returns rows plus the exact total count.
 */
export const GET: APIRoute = async ({ url, locals }) => {
  if (!locals.supabase || !locals.profile) return json({ error: 'Authentication required' }, 401);

  const rawQ = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
  const limit = Math.min(96, Math.max(1, Number(url.searchParams.get('limit')) || 48));
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
  // Strip PostgREST operators from user input before embedding in `or()`.
  const q = rawQ.replace(/[%(),*]/g, ' ').trim();

  let query = locals.supabase
    .from('media')
    .select('id, url, file_name, mime_type, size_bytes, width, height, alt_text, caption, created_at, uploaded_by(display_name)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (q) query = query.or(`file_name.ilike.%${q}%,alt_text.ilike.%${q}%`);

  const { data, error, count } = await query;
  if (error) return json({ error: error.message }, 500);

  return json({ media: data ?? [], total: count ?? 0, offset, limit });
};

/** Turns a filename into a safe URL path fragment. */
function keySafe(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'image'
  );
}

export const POST: APIRoute = async ({ request, locals }) => {
  if (!locals.supabase || !locals.profile) return json({ error: 'Authentication required' }, 401);
  const profile = locals.profile;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ error: 'Expected multipart/form-data' }, 400);
  }

  const file = form.get('file');
  if (!(file instanceof File)) return json({ error: 'Missing file field' }, 400);

  const altText = String(form.get('altText') ?? '').slice(0, 500).trim();
  const mime = file.type || 'application/octet-stream';

  if (!ALLOWED_MIME.has(mime)) {
    return json({ error: `Unsupported image type: ${mime}` }, 415);
  }
  if (file.size <= 0) return json({ error: 'File is empty' }, 400);
  if (file.size > MAX_BYTES) {
    return json({ error: 'Image is larger than 10 MB' }, 413);
  }

  let admin;
  try {
    admin = getSupabaseAdminClient();
  } catch {
    return json({ error: 'Media uploads are not configured (missing service key)' }, 503);
  }

  // Per-user namespace + timestamp keeps keys unique and collision-free.
  const dot = file.name.lastIndexOf('.');
  const ext = dot > 0 ? file.name.slice(dot).toLowerCase() : '';
  const objectKey = `${profile.id}/${Date.now()}-${keySafe(file.name.replace(/\.[^.]*$/, ''))}${ext}`;

  const buffer = await file.arrayBuffer();
  const { error: uploadError } = await admin.storage
    .from('media')
    .upload(objectKey, buffer, { contentType: mime, upsert: false });

  if (uploadError) {
    return json({ error: `Storage rejected the upload: ${uploadError.message}` }, 500);
  }

  const { data: publicUrlData } = admin.storage.from('media').getPublicUrl(objectKey);

  const { data: row, error: insertError } = await admin
    .from('media')
    .insert({
      object_key: objectKey,
      url: publicUrlData.publicUrl,
      file_name: file.name.slice(0, 200),
      mime_type: mime,
      size_bytes: file.size,
      uploaded_by: profile.id,
      alt_text: altText,
    })
    .select('id, url, alt_text')
    .maybeSingle();

  if (insertError || !row) {
    // Best effort: remove the orphaned object so storage and table stay in sync.
    await admin.storage.from('media').remove([objectKey]);
    return json({ error: `Could not record the upload: ${insertError?.message ?? 'unknown'}` }, 500);
  }

  return json({ media: { id: row.id, url: row.url, altText: row.alt_text ?? '' } });
};
