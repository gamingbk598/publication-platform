import type { SupabaseClient } from '@supabase/supabase-js';
import type { ContentBlock } from '../types/article';

/**
 * Server-side helpers shared by the article API endpoints.
 * Pure functions plus small Supabase queries — no business rules that the
 * database does not already enforce (RLS + guard_publish are the wall).
 */

/** 'My Big Article! (v2)' → 'my-big-article-v2' */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 190);
}

/** Unique slug: 'my-title', 'my-title-2', 'my-title-3', … */
export async function uniqueSlug(
  sb: SupabaseClient,
  desired: string,
  ignoreArticleId?: string,
): Promise<string> {
  const base = desired || 'untitled';
  let candidate = base;
  for (let i = 2; i < 100; i++) {
    const { data } = await sb.from('articles').select('id').eq('slug', candidate).maybeSingle();
    const clash = data && data.id !== ignoreArticleId;
    if (!clash) return candidate;
    candidate = `${base}-${i}`;
  }
  return `${base}-${Date.now()}`;
}

/** Rough reading time: ~220 wpm over the rendered text of all blocks. */
export function readingMinutes(blocks: ContentBlock[]): number {
  const words = blocks
    .map((b) => {
      switch (b.type) {
        case 'heading':
        case 'paragraph':
          return b.text;
        case 'quote':
          return b.text + ' ' + (b.attribution ?? '');
        case 'list':
          return b.items.join(' ');
        case 'code':
          return b.code;
        default:
          return '';
      }
    })
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}

/**
 * Validate and normalise untrusted body JSON into safe ContentBlocks.
 * Everything unknown is dropped — the stored body is always a known shape,
 * and the public renderer only ever handles these types.
 */
export function sanitizeBlocks(input: unknown): ContentBlock[] {
  if (!Array.isArray(input)) return [];
  const out: ContentBlock[] = [];
  for (const raw of input.slice(0, 300)) {
    if (typeof raw !== 'object' || raw === null) continue;
    const b = raw as Record<string, unknown>;
    const text = typeof b.text === 'string' ? b.text.slice(0, 10_000) : '';
    switch (b.type) {
      case 'heading':
        out.push({ type: 'heading', level: b.level === 3 ? 3 : 2, text });
        break;
      case 'paragraph':
        if (text.trim()) out.push({ type: 'paragraph', text });
        break;
      case 'quote':
        out.push({
          type: 'quote',
          text,
          attribution: typeof b.attribution === 'string' ? b.attribution.slice(0, 300) : undefined,
        });
        break;
      case 'list': {
        const items = Array.isArray(b.items)
          ? b.items.filter((i): i is string => typeof i === 'string').slice(0, 100)
          : [];
        out.push({ type: 'list', ordered: b.ordered === true, items });
        break;
      }
      case 'code':
        out.push({
          type: 'code',
          language: typeof b.language === 'string' ? b.language.slice(0, 40) : 'text',
          code: typeof b.code === 'string' ? b.code.slice(0, 20_000) : '',
        });
        break;
      case 'image': {
        // Media library (Phase 8): only http(s) URLs from the library are kept;
        // an image block without a URL is dropped (nothing to render).
        const url =
          typeof b.url === 'string' && /^https?:\/\//i.test(b.url) ? b.url.slice(0, 2048) : undefined;
        if (!url) break;
        out.push({
          type: 'image',
          url,
          caption: typeof b.caption === 'string' ? b.caption.slice(0, 300) : undefined,
        });
        break;
      }
      default:
        break; // unknown block type → dropped
    }
  }
  return out;
}

/**
 * Resolve a list of tag names into tag rows the current user may attach.
 * Authors cannot create tags (RLS: "tags managed by editors"), so unknown
 * names are silently skipped for them instead of failing the whole save.
 */
export async function resolveTags(
  sb: SupabaseClient,
  names: string[],
  canCreate: boolean,
): Promise<{ id: string }[]> {
  const wanted = [...new Set(names.map((n) => n.trim()).filter((n) => n && n.length <= 40))].slice(
    0,
    12,
  );
  if (wanted.length === 0) return [];

  const slugs = wanted.map(slugify).filter(Boolean);
  const { data: existing } = await sb.from('tags').select('id, slug').in('slug', slugs);
  const have = new Set((existing ?? []).map((t) => t.slug));
  const missing = wanted.filter((n) => !have.has(slugify(n)));

  let created: { id: string; slug: string }[] = [];
  if (canCreate && missing.length) {
    const rows = missing.map((name) => ({ name, slug: slugify(name) }));
    const { data } = await sb.from('tags').insert(rows).select('id, slug');
    created = data ?? [];
  }

  return [...(existing ?? []), ...created].map((t) => ({ id: t.id }));
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

// ── Reader polls (migration 0007) ─────────────────────────────────────────

/** What the editor sends for an article's poll (null = no poll / remove it). */
export interface PollPayload {
  question: string;
  options: { id?: string; label: string }[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validates and normalizes the poll part of an article save payload.
 * Returns { ok: true, value } where value is null (no poll / remove it) or
 * the normalized payload, or { ok: false, error } with a readable message.
 */
export function parsePoll(
  input: unknown,
): { ok: true; value: PollPayload | null } | { ok: false; error: string } {
  if (input === undefined || input === null) return { ok: true, value: null };

  if (typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Poll must be an object with a question and options.' };
  }
  const raw = input as Record<string, unknown>;
  const question = typeof raw.question === 'string' ? raw.question.trim() : '';
  if (question.length < 3 || question.length > 200) {
    return { ok: false, error: 'Poll question must be between 3 and 200 characters.' };
  }
  if (!Array.isArray(raw.options)) {
    return { ok: false, error: 'Poll must have an options list.' };
  }

  const options: { id?: string; label: string }[] = [];
  const seen = new Set<string>();
  for (const entry of raw.options) {
    if (typeof entry !== 'object' || entry === null) {
      return { ok: false, error: 'Every poll option must be an object.' };
    }
    const opt = entry as Record<string, unknown>;
    const label = typeof opt.label === 'string' ? opt.label.trim() : '';
    if (label.length < 1 || label.length > 100) {
      return { ok: false, error: 'Poll options must be between 1 and 100 characters.' };
    }
    const key = label.toLowerCase();
    if (seen.has(key)) return { ok: false, error: `Duplicate poll option: "${label}".` };
    seen.add(key);
    options.push({
      ...(typeof opt.id === 'string' && UUID_RE.test(opt.id) ? { id: opt.id } : {}),
      label,
    });
  }
  if (options.length < 2 || options.length > 6) {
    return { ok: false, error: 'A poll needs between 2 and 6 options.' };
  }
  return { ok: true, value: { question, options } };
}

/**
 * Applies a poll to an article (create, update, or remove).
 *
 * Vote-preserving sync: existing options matched by id are renamed in place
 * (their votes stay counted); new options are appended; options no longer in
 * the payload are deleted (their votes go with them). Positions are assigned
 * once at creation and never reshuffled, so the unique (poll_id, position)
 * constraint can never be violated by an update.
 *
 * Runs under the caller's session — RLS decides whether they may manage
 * this article's poll. Returns an error message or null on success.
 */
export async function applyPoll(
  sb: SupabaseClient,
  articleId: string,
  poll: PollPayload | null,
  profileId: string,
): Promise<string | null> {
  const { data: existing } = await sb
    .from('polls')
    .select('id, question, poll_options(id, label, position)')
    .eq('article_id', articleId)
    .maybeSingle();

  // Removal.
  if (!poll) {
    if (existing) await sb.from('polls').delete().eq('id', existing.id);
    return null;
  }

  let pollId: string;

  if (existing) {
    // Update the question only when it actually changed.
    if (existing.question !== poll.question) {
      const { error } = await sb
        .from('polls')
        .update({ question: poll.question, updated_at: new Date().toISOString() })
        .eq('id', existing.id);
      if (error) return 'Could not save the poll: ' + error.message;
    }
    pollId = existing.id;
  } else {
    const { data: created, error } = await sb
      .from('polls')
      .insert({ article_id: articleId, question: poll.question, created_by: profileId })
      .select('id')
      .single();
    if (error || !created) return 'Could not save the poll: ' + (error?.message ?? 'unknown');
    pollId = created.id;
  }

  const existingOptions = existing?.poll_options ?? [];
  const incomingIds = new Set(poll.options.map((o) => o.id).filter(Boolean) as string[]);

  // Delete options that are no longer in the payload.
  const toDelete = existingOptions.filter((o) => !incomingIds.has(o.id));
  if (toDelete.length) {
    await sb.from('poll_options').delete().in('id', toDelete.map((o) => o.id));
  }

  // Rename existing options in place (votes are never touched).
  let nextPosition =
    existingOptions.length > 0
      ? Math.max(...existingOptions.map((o) => o.position)) + 1
      : 0;
  for (const opt of poll.options) {
    if (opt.id) {
      const current = existingOptions.find((o) => o.id === opt.id);
      if (!current) continue; // forged id: RLS blocks it anyway
      if (current.label !== opt.label) {
        const { error } = await sb.from('poll_options').update({ label: opt.label }).eq('id', opt.id);
        if (error) return 'Could not save a poll option: ' + error.message;
      }
    } else {
      const { error } = await sb
        .from('poll_options')
        .insert({ poll_id: pollId, position: nextPosition++, label: opt.label });
      if (error) return 'Could not save a poll option: ' + error.message;
    }
  }

  return null;
}
