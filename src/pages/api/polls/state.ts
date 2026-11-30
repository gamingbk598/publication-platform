import type { APIRoute } from 'astro';
import { json } from '../../../lib/studio-articles';
import { getSupabaseAdminClient } from '../../../lib/supabase/server';

/**
 * GET /api/polls/state?pollId=… — the reader's current view of a poll:
 * question, per-option counts and percentages, the total, and which option
 * THIS browser already voted for.
 *
 * Identity, in order: the `pv` cookie token; if that token has not voted but
 * the same network (salted IP hash) has, the recorded vote's token is used
 * so the browser still sees its highlighted choice after cookies were cleared.
 *
 * Not edge-cached (middleware skips /api), so every reader gets their own
 * personalized state — the article page itself may be served from cache.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VOTER_COOKIE = 'pv';
const IP_SALT = 'dyh-poll-votes-v1';

async function ipHash(request: Request): Promise<string> {
  const ip =
    request.headers.get('CF-Connecting-IP') ??
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ??
    'unknown';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(IP_SALT + ':' + ip));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const GET: APIRoute = async ({ url, request, cookies }) => {
  const admin = getSupabaseAdminClient();
  if (!admin) return json({ error: 'Polls are not configured' }, 503);

  const pollId = url.searchParams.get('pollId') ?? '';
  if (!UUID_RE.test(pollId)) return json({ error: 'Invalid poll id' }, 400);

  const cookieToken = cookies.get(VOTER_COOKIE)?.value ?? '';
  let voterToken = UUID_RE.test(cookieToken) ? cookieToken : null;

  // Token never voted here? Fall back to the network's recorded vote so a
  // cookie-cleared reader still sees their result instead of the vote form.
  const { data: existing } = await admin
    .from('poll_votes')
    .select('voter_token')
    .eq('poll_id', pollId)
    .or(
      [
        voterToken ? `voter_token.eq.${voterToken}` : null,
        `ip_hash.eq.${await ipHash(request)}`,
      ]
        .filter(Boolean)
        .join(','),
    )
    .limit(1);
  if (existing && existing.length > 0) voterToken = existing[0].voter_token;

  const { data: state } = await admin.rpc('poll_state', {
    p_poll_id: pollId,
    p_voter_token: voterToken,
  });
  return json({ state: state ?? null });
};
