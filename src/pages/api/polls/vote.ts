import type { APIRoute } from 'astro';
import { json } from '../../../lib/studio-articles';
import { getSupabaseAdminClient } from '../../../lib/supabase/server';

/**
 * POST /api/polls/vote — an anonymous reader votes on an article poll.
 * Body: { optionId }
 *
 * One vote per reader per poll, WITHOUT any account:
 *  1. The reader's identity is a random uuid in an HttpOnly cookie (`pv`),
 *     minted on the first vote and kept for 10 years.
 *  2. The vote row is written by the service-role admin client — this
 *     endpoint is the only gate (poll_votes has NO public RLS policies, so
 *     ballot stuffing via direct PostgREST calls with the anon key is
 *     impossible).
 *  3. The unique (poll_id, voter_token) constraint makes a second vote from
 *     the same browser impossible — refresh, replay, double click, script.
 *  4. A salted SHA-256 hash of the caller's IP is stored as a secondary
 *     signal: clearing cookies does not grant a second vote from the same
 *     network.
 *
 * Voting is only allowed while the poll's article is published.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VOTER_COOKIE = 'pv';
const TEN_YEARS = 60 * 60 * 24 * 365 * 10;
const IP_SALT = 'dyh-poll-votes-v1';

async function ipHash(request: Request): Promise<string> {
  const ip =
    request.headers.get('CF-Connecting-IP') ??
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ??
    'unknown';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(IP_SALT + ':' + ip));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const POST: APIRoute = async ({ request, cookies }) => {
  const admin = getSupabaseAdminClient();
  if (!admin) return json({ error: 'Polls are not configured' }, 503);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }
  const optionId = typeof body.optionId === 'string' ? body.optionId : '';
  if (!UUID_RE.test(optionId)) return json({ error: 'Invalid option id' }, 400);

  // Voter token: read the cookie, or mint a new one (set on the response).
  let token = cookies.get(VOTER_COOKIE)?.value ?? '';
  if (!UUID_RE.test(token)) token = crypto.randomUUID();
  cookies.set(VOTER_COOKIE, token, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: TEN_YEARS,
  });

  // Resolve the option → poll → article, and confirm the article is live.
  const { data: option } = await admin
    .from('poll_options')
    .select(
      `id, poll_id,
       poll:polls!poll_options_poll_id_fkey(article:articles!polls_article_id_fkey(id, status, published_at))`,
    )
    .eq('id', optionId)
    .maybeSingle();

  const article = (option as { poll?: { article?: { status: string; published_at: string } } })
    ?.poll?.article;
  if (
    !option ||
    !article ||
    article.status !== 'published' ||
    new Date(article.published_at) > new Date()
  ) {
    return json({ error: 'Poll not found' }, 404);
  }
  const pollId = option.poll_id;

  // Already voted? (Same browser token, or the same network after cookies
  // were cleared.) Return the current state — never a second vote.
  const hash = await ipHash(request);
  const { data: existing } = await admin
    .from('poll_votes')
    .select('option_id, voter_token')
    .eq('poll_id', pollId)
    .or(`voter_token.eq.${token},ip_hash.eq.${hash}`)
    .limit(1);

  let stateToken = token;
  if (existing && existing.length > 0) {
    // This browser (or its network) already voted: report the recorded
    // vote's token so the response highlights the chosen option.
    stateToken = existing[0].voter_token;
  } else {
    const { error } = await admin.from('poll_votes').insert({
      poll_id: pollId,
      option_id: optionId,
      voter_token: token,
      ip_hash: hash,
    });
    // A unique-violation here means a racing duplicate request won — the
    // reader still gets the current state back, and exactly one vote exists.
    if (error && error.code !== '23505') {
      return json({ error: 'Could not record the vote' }, 500);
    }
  }

  const { data: state } = await admin.rpc('poll_state', {
    p_poll_id: pollId,
    p_voter_token: stateToken,
  });
  return json({ state: state ?? null });
};
