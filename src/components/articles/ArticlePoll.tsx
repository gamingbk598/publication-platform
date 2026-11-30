import { useEffect, useState } from 'react';

/**
 * Reader opinion poll for the public article page (migration 0007).
 *
 * Mounts with the static poll structure (id, question, options) baked into
 * the page, then loads the LIVE personalized state from /api/polls/state —
 * so the article page itself can stay edge-cached while every reader gets
 * their own view. After a vote, the results with percentages replace the
 * form without a reload.
 *
 * One vote per reader, enforced server-side: the unique (poll_id,
 * voter_token) constraint plus the recorded IP hash make refreshing or
 * switching options impossible — the API simply returns the recorded state.
 */

interface Props {
  pollId: string;
  question: string;
  options: { id: string; label: string }[];
}

interface PollState {
  id: string;
  question: string;
  total: number;
  votedOptionId: string | null;
  options: { id: string; label: string; votes: number; pct: number }[];
}

export default function ArticlePoll({ pollId, question, options }: Props) {
  const [state, setState] = useState<PollState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/polls/state?pollId=${pollId}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('unavailable');
        const data = await res.json();
        if (!cancelled) setState(data.state as PollState | null);
      })
      .catch(() => {
        if (!cancelled) setError('This poll is not available right now.');
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [pollId]);

  async function vote(optionId: string) {
    if (busy || state?.votedOptionId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/polls/vote', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ optionId }),
      });
      const data = await res.json();
      if (!res.ok || !data.state) throw new Error(data.error ?? 'vote failed');
      setState(data.state as PollState);
    } catch {
      setError('Could not record your vote — please try again.');
    }
    setBusy(false);
  }

  const hasVoted = Boolean(state?.votedOptionId);

  return (
    <section
      aria-label="Reader poll"
      className="mt-12 rounded-card border border-ink-200 bg-ink-50 p-6"
    >
      <p className="text-xs font-semibold uppercase tracking-widest text-ink-400">
        Reader poll
      </p>
      <h2 className="mt-2 font-display text-xl font-bold text-ink-950">
        {state?.question ?? question}
      </h2>

      {error && <p className="mt-4 text-sm text-accent-700">{error}</p>}

      {!loaded && !error && (
        <div className="mt-4 space-y-2" aria-hidden="true">
          {options.map((o) => (
            <div key={o.id} className="h-10 animate-pulse rounded-card bg-ink-100" />
          ))}
        </div>
      )}

      {loaded && state && !hasVoted && (
        <ul className="mt-4 space-y-2">
          {state.options.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => vote(o.id)}
                className="w-full rounded-card border border-ink-300 bg-white px-4 py-2.5 text-left text-sm font-medium text-ink-800 transition hover:border-ink-950 hover:bg-ink-100 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {o.label}
              </button>
            </li>
          ))}
          <li className="pt-1 text-xs text-ink-400">
            One vote per reader — pick your answer to see the results.
          </li>
        </ul>
      )}

      {loaded && state && hasVoted && (
        <div className="mt-4">
          <ul className="space-y-3">
            {state.options.map((o) => {
              const mine = o.id === state.votedOptionId;
              return (
                <li key={o.id}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span
                      className={`font-medium ${mine ? 'text-ink-950' : 'text-ink-700'}`}
                    >
                      {o.label}
                      {mine && <span className="ml-2 text-xs font-semibold text-accent-700">Your vote</span>}
                    </span>
                    <span className="shrink-0 tabular-nums text-ink-600">
                      {o.pct}%
                    </span>
                  </div>
                  <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-ink-100">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${mine ? 'bg-accent-600' : 'bg-ink-400'}`}
                      style={{ width: `${Math.max(o.pct, o.votes > 0 ? 2 : 0)}%` }}
                      role="presentation"
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="mt-4 text-xs text-ink-400">
            {state.total === 1 ? '1 vote' : `${state.total} votes`} — thanks for
            weighing in.
          </p>
        </div>
      )}
    </section>
  );
}
