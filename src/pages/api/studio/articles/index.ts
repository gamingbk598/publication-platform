import type { APIRoute } from 'astro';
import {
  applyPoll,
  json,
  parsePoll,
  readingMinutes,
  resolveTags,
  sanitizeBlocks,
  slugify,
  uniqueSlug,
} from '../../../../lib/studio-articles';

/**
 * POST /api/studio/articles — create a new draft.
 *
 * The database enforces the real rules (RLS "authors create own drafts":
 * author_id must be the caller and status must be 'draft'), so this handler
 * only shapes the payload. Editors may additionally set author_id to someone
 * else; authors always get themselves.
 */

const CONTENT_TYPES = [
  'news',
  'article',
  'blog',
  'opinion',
  'analysis',
  'guide',
  'review',
  'interview',
  'explainer',
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const POST: APIRoute = async ({ request, locals }) => {
  if (!locals.supabase || !locals.profile) return json({ error: 'Authentication required' }, 401);
  const sb = locals.supabase;
  const profile = locals.profile;
  const isEditor = profile.role === 'owner' || profile.role === 'editor';

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const title = String(body.title ?? '').trim();
  if (title.length < 1 || title.length > 200) {
    return json({ error: 'Title must be between 1 and 200 characters' }, 400);
  }
  const contentType = CONTENT_TYPES.includes(String(body.contentType))
    ? String(body.contentType)
    : 'article';

  const blocks = sanitizeBlocks(body.body);
  const slug = await uniqueSlug(sb, slugify(String(body.slug ?? '').trim() || title));

  // Validate the optional poll before creating anything (fail fast, no
  // half-created articles when the poll payload is malformed).
  const pollParsed = parsePoll(body.poll);
  if (!pollParsed.ok) return json({ error: pollParsed.error }, 400);
  const poll = pollParsed.value;

  // Editors may create on behalf of an author; authors always create for
  // themselves (RLS rejects anything else anyway).
  const authorId =
    isEditor && typeof body.authorId === 'string' && body.authorId ? body.authorId : profile.id;

  const { data: article, error } = await sb
    .from('articles')
    .insert({
      title,
      subtitle: String(body.subtitle ?? '').slice(0, 300),
      slug,
      excerpt: String(body.excerpt ?? '').slice(0, 500),
      content_type: contentType,
      category_id: typeof body.categoryId === 'string' && body.categoryId ? body.categoryId : null,
      author_id: authorId,
      body: blocks,
      reading_minutes: readingMinutes(blocks),
      status: 'draft',
      event_date:
        contentType === 'news' && typeof body.eventDate === 'string' && body.eventDate
          ? body.eventDate
          : null,
      location:
        contentType === 'news' && typeof body.location === 'string'
          ? body.location.slice(0, 120)
          : null,
      image_caption:
        typeof body.imageCaption === 'string' ? body.imageCaption.slice(0, 300) : '',
      featured_image_id:
        typeof body.featuredImageId === 'string' && UUID_RE.test(body.featuredImageId)
          ? body.featuredImageId
          : null,
      last_edited_by: profile.id,
    })
    .select('id, slug, title, status')
    .single();

  if (error || !article) {
    return json({ error: 'Could not create the article: ' + (error?.message ?? 'unknown') }, 500);
  }

  // Best-effort tag attach (authors can only use existing tags).
  const tagNames = Array.isArray(body.tags)
    ? body.tags.filter((t): t is string => typeof t === 'string')
    : [];
  if (tagNames.length) {
    const tags = await resolveTags(sb, tagNames, isEditor);
    if (tags.length) {
      await sb
        .from('article_tags')
        .insert(tags.map((t) => ({ article_id: article.id, tag_id: t.id })));
    }
  }

  // Optional reader poll (same payload as PATCH: question + 2–6 options).
  if (poll) {
    const pollError = await applyPoll(sb, article.id, poll, profile.id);
    if (pollError) return json({ error: pollError }, 500);
  }

  await sb.rpc('write_audit_log', {
    p_action: 'article.created',
    p_entity_type: 'article',
    p_entity_id: article.id,
    p_details: { title: article.title, slug: article.slug, ...(poll ? { poll: true } : {}) },
  });

  return json({ article }, 201);
};
