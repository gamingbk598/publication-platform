import { useCallback, useEffect, useState } from 'react';

/**
 * AnalyticsDashboard — the studio analytics view.
 *
 * Fetches /api/studio/analytics (editors+ only) and renders: overview stat
 * cards, a traffic trend chart, traffic sources, audience breakdowns
 * (country / device / browser / OS) and per-article analytics. Daily /
 * weekly / monthly buckets, date filters and CSV export included.
 */

interface Overview {
  pageviews: number;
  visitors: number;
  sessions: number;
  engagedSessions: number;
  totalEngagedSeconds: number;
  avgScroll: number;
}

interface SeriesRow {
  bucket: string; // YYYY-MM-DD (start of the bucket)
  views: number;
  visitors: number;
  sessions: number;
}

interface SourceRow {
  source: string;
  views: number;
  visitors: number;
}

interface BreakdownRow {
  key: string;
  views: number;
  visitors: number;
}

interface Audience {
  countries: BreakdownRow[];
  devices: BreakdownRow[];
  browsers: BreakdownRow[];
  os: BreakdownRow[];
}

interface ArticleRow {
  slug: string;
  title: string;
  status: string;
  views: number;
  readers: number;
  avg_seconds: number;
  avg_scroll: number;
}

interface Report {
  from: string;
  to: string;
  bucket: 'day' | 'week' | 'month';
  overview: Overview;
  series: SeriesRow[];
  sources: SourceRow[];
  audience: Audience;
  articles: ArticleRow[];
}

const isoDaysAgo = (days: number): string =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

const fmtSecs = (s: number): string => {
  const secs = Math.max(0, Math.round(s));
  if (secs < 60) return `${secs}s`;
  const m = Math.floor(secs / 60);
  const r = secs % 60;
  return r ? `${m}m ${r}s` : `${m}m`;
};

const fmtPct = (n: number): string => `${Math.round(n * 1000) / 10}%`;

const card = 'rounded-card border border-ink-200 bg-white p-6';
const th = 'px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-ink-400';
const td = 'px-3 py-2 text-sm text-ink-800';

/** Rows → CSV file download (quotes anything risky). */
function downloadCsv(name: string, rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return /["`,\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const csv = rows.map((r) => r.map(esc).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function Bar({ label, value, max, title }: { label: string; value: number; max: number; title: string }) {
  const h = max > 0 ? Math.max(value > 0 ? 4 : 0, Math.round((value / max) * 100)) : 0;
  return (
    <div className="flex min-w-[14px] flex-1 flex-col items-center gap-1" title={title}>
      <div
        className={`w-full rounded-t-sm ${value > 0 ? 'bg-ink-900' : 'bg-ink-100'}`}
        style={{ height: `${h}px` }}
      />
      <span className="text-[9px] leading-none text-ink-400">{label}</span>
    </div>
  );
}

function BreakdownList({ rows, total }: { rows: BreakdownRow[]; total: number }) {
  if (rows.length === 0) return <p className="text-xs text-ink-400">No data yet.</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.key} title={`${r.views} views · ${r.visitors} unique`}>
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="truncate font-medium capitalize text-ink-800">{r.key}</span>
            <span className="shrink-0 text-ink-400">
              {r.views} ({fmtPct(total > 0 ? r.views / total : 0)})
            </span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-ink-100">
            <div
              className="h-1.5 rounded-full bg-ink-700"
              style={{ width: `${total > 0 ? Math.max(2, (r.views / total) * 100) : 0}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function AnalyticsDashboard() {
  const [from, setFrom] = useState(isoDaysAgo(27));
  const [to, setTo] = useState(isoDaysAgo(0));
  const [bucket, setBucket] = useState<'day' | 'week' | 'month'>('day');
  const [data, setData] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/studio/analytics?from=${from}&to=${to}&bucket=${bucket}`);
      // Never trust the body to be our JSON: redirects / error pages return
      // HTML, which must not be swallowed by a generic message.
      const text = await res.text();
      let body: Record<string, unknown> | null = null;
      try {
        body = text ? (JSON.parse(text) as Record<string, unknown>) : null;
      } catch {
        body = null; // non-JSON response (e.g. an error page)
      }
      if (!res.ok || !body || !('overview' in body)) {
        const detail =
          (typeof body?.error === 'string' && body.error) ||
          (res.redirected ? `Signed out while loading (HTTP ${res.status})` : `HTTP ${res.status}`);
        const hint = typeof body?.hint === 'string' ? ` ${body.hint}` : '';
        setError(`${detail}${hint}`);
        setData(null);
      } else {
        setData(body as unknown as Report);
      }
    } catch {
      setError('Could not load analytics — network error.');
    } finally {
      setLoading(false);
    }
  }, [from, to, bucket]);

  useEffect(() => {
    void load();
  }, [load]);

  const setPreset = (days: number) => {
    setFrom(isoDaysAgo(days - 1));
    setTo(isoDaysAgo(0));
  };

  const o = data?.overview;
  const sessions = o?.sessions ?? 0;
  const engaged = o?.engagedSessions ?? 0;
  const engagementRate = sessions > 0 ? engaged / sessions : 0;
  const avgEngagement = sessions > 0 ? (o?.totalEngagedSeconds ?? 0) / sessions : 0;

  const label = (b: string) => (bucket === 'month' ? b.slice(0, 7) : b.slice(5));
  const maxViews = Math.max(1, ...(data?.series ?? []).map((s) => s.views));

  const exportReport = () => {
    if (!data) return;
    const rows: (string | number)[][] = [
      ['Website analytics report'],
      ['Period', `${data.from} to ${data.to}`],
      [],
      ['Overview'],
      ['Page views', o?.pageviews ?? 0],
      ['Unique visitors', o?.visitors ?? 0],
      ['Sessions', sessions],
      ['Engaged sessions', engaged],
      ['Avg engagement time (seconds)', Math.round(avgEngagement)],
      ['Engagement rate', fmtPct(engagementRate)],
      ['Bounce rate', fmtPct(1 - engagementRate)],
      ['Avg scroll depth', `${o?.avgScroll ?? 0}%`],
      [],
      ['Traffic sources'],
      ['Source', 'Views', 'Unique visitors'],
      ...data.sources.map((s) => [s.source, s.views, s.visitors]),
      [],
      ['Audience — countries'],
      ['Country', 'Views', 'Unique visitors'],
      ...data.audience.countries.map((r) => [r.key, r.views, r.visitors]),
      [],
      ['Audience — devices'],
      ['Device', 'Views', 'Unique visitors'],
      ...data.audience.devices.map((r) => [r.key, r.views, r.visitors]),
      [],
      ['Audience — browsers'],
      ['Browser', 'Views', 'Unique visitors'],
      ...data.audience.browsers.map((r) => [r.key, r.views, r.visitors]),
      [],
      ['Audience — operating systems'],
      ['OS', 'Views', 'Unique visitors'],
      ...data.audience.os.map((r) => [r.key, r.views, r.visitors]),
      [],
      [`Trend (${data.bucket})`],
      ['Bucket', 'Views', 'Unique visitors', 'Sessions'],
      ...data.series.map((s) => [s.bucket, s.views, s.visitors, s.sessions]),
    ];
    downloadCsv(`analytics-report-${data.from}-to-${data.to}.csv`, rows);
  };

  const exportArticles = () => {
    if (!data) return;
    downloadCsv(`analytics-articles-${data.from}-to-${data.to}.csv`, [
      ['Article', 'Slug', 'Status', 'Views', 'Unique readers', 'Avg time on page (s)', 'Avg scroll (%)'],
      ...data.articles.map((a) => [
        a.title,
        a.slug,
        a.status,
        a.views,
        a.readers,
        a.avg_seconds,
        a.avg_scroll,
      ]),
    ]);
  };

  const btn =
    'rounded-card border border-ink-200 px-3 py-1.5 text-xs font-semibold text-ink-600 transition hover:bg-ink-100';

  return (
    <div className="space-y-6">
      {error && (
        <p className="rounded-card border border-accent-200 bg-accent-50 px-4 py-3 text-sm text-accent-800">
          {error}
        </p>
      )}

      {/* ── Toolbar ─────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2">
        {([7, 28, 90] as const).map((d) => (
          <button key={d} type="button" className={btn} onClick={() => setPreset(d)}>
            Last {d} days
          </button>
        ))}
        <span className="mx-1 h-5 w-px bg-ink-200" />
        <label className="flex items-center gap-1 text-xs text-ink-500">
          From
          <input
            type="date"
            value={from}
            max={to}
            onChange={(e) => e.target.value && setFrom(e.target.value)}
            className="rounded-card border border-ink-200 px-2 py-1 text-xs"
          />
        </label>
        <label className="flex items-center gap-1 text-xs text-ink-500">
          To
          <input
            type="date"
            value={to}
            max={isoDaysAgo(0)}
            onChange={(e) => e.target.value && setTo(e.target.value)}
            className="rounded-card border border-ink-200 px-2 py-1 text-xs"
          />
        </label>
        <span className="mx-1 h-5 w-px bg-ink-200" />
        <select
          value={bucket}
          onChange={(e) => setBucket(e.target.value as 'day' | 'week' | 'month')}
          className="rounded-card border border-ink-200 px-2 py-1.5 text-xs font-semibold text-ink-700"
        >
          <option value="day">Daily</option>
          <option value="week">Weekly</option>
          <option value="month">Monthly</option>
        </select>
        <button type="button" className={btn} onClick={() => void load()} disabled={loading}>
          {loading ? 'Loading…' : 'Refresh'}
        </button>
        <span className="grow" />
        <button type="button" className={btn} onClick={exportArticles} disabled={!data?.articles.length}>
          Export articles (CSV)
        </button>
        <button
          type="button"
          className="rounded-card bg-ink-950 px-3 py-1.5 text-xs font-semibold text-paper transition hover:bg-ink-800 disabled:opacity-50"
          onClick={exportReport}
          disabled={!data}
        >
          Export full report (CSV)
        </button>
      </div>

      {/* ── Overview stat cards ─────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        {[
          { label: 'Page views', value: (o?.pageviews ?? 0).toLocaleString() },
          { label: 'Unique visitors', value: (o?.visitors ?? 0).toLocaleString() },
          { label: 'Sessions', value: sessions.toLocaleString() },
          { label: 'Avg engagement time', value: fmtSecs(avgEngagement) },
          { label: 'Engagement rate', value: fmtPct(engagementRate) },
          { label: 'Bounce rate', value: fmtPct(1 - engagementRate) },
        ].map((s) => (
          <div key={s.label} className={card}>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">{s.label}</p>
            <p className="mt-2 font-display text-2xl font-bold text-ink-950">{s.value}</p>
          </div>
        ))}
      </div>

      {/* ── Trend chart ─────────────────────────────────────────────────── */}
      <div className={card}>
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-lg font-bold text-ink-950">Traffic trend</h2>
          <p className="text-xs text-ink-400 capitalize">{bucket === 'day' ? 'Daily' : bucket} views</p>
        </div>
        {data && data.series.length > 0 ? (
          <div className="mt-4 overflow-x-auto pb-1">
            <div className="flex min-w-full items-end gap-1" style={{ height: '140px' }}>
              {data.series.map((s) => (
                <Bar
                  key={s.bucket}
                  label={label(s.bucket)}
                  value={s.views}
                  max={maxViews}
                  title={`${s.bucket}: ${s.views} views · ${s.visitors} visitors · ${s.sessions} sessions`}
                />
              ))}
            </div>
          </div>
        ) : (
          <p className="mt-4 text-sm text-ink-400">No traffic recorded in this period yet.</p>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* ── Traffic sources ──────────────────────────────────────────── */}
        <div className={card}>
          <h2 className="font-display text-lg font-bold text-ink-950">Traffic sources</h2>
          {data && data.sources.length > 0 ? (
            <table className="mt-4 w-full">
              <thead>
                <tr>
                  <th className={th}>Source</th>
                  <th className={`${th} text-right`}>Views</th>
                  <th className={`${th} text-right`}>Visitors</th>
                  <th className={`${th} text-right`}>Share</th>
                </tr>
              </thead>
              <tbody>
                {data.sources.map((s) => (
                  <tr key={s.source} className="border-t border-ink-100">
                    <td className={`${td} font-medium`}>{s.source}</td>
                    <td className={`${td} text-right`}>{s.views.toLocaleString()}</td>
                    <td className={`${td} text-right`}>{s.visitors.toLocaleString()}</td>
                    <td className={`${td} text-right text-ink-400`}>
                      {fmtPct((o?.pageviews ?? 0) > 0 ? s.views / (o?.pageviews ?? 1) : 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="mt-4 text-sm text-ink-400">No traffic recorded in this period yet.</p>
          )}
        </div>

        {/* ── Audience ────────────────────────────────────────────────── */}
        <div className={card}>
          <h2 className="font-display text-lg font-bold text-ink-950">Audience</h2>
          {data && data.audience.countries.length + data.audience.devices.length > 0 ? (
            <div className="mt-4 grid gap-6 sm:grid-cols-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                  Country / region
                </h3>
                <div className="mt-3">
                  <BreakdownList
                    rows={data.audience.countries}
                    total={data.audience.countries.reduce((n, r) => n + r.views, 0)}
                  />
                </div>
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                  Device (mobile vs desktop)
                </h3>
                <div className="mt-3">
                  <BreakdownList
                    rows={data.audience.devices}
                    total={data.audience.devices.reduce((n, r) => n + r.views, 0)}
                  />
                </div>
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-400">Browser</h3>
                <div className="mt-3">
                  <BreakdownList
                    rows={data.audience.browsers}
                    total={data.audience.browsers.reduce((n, r) => n + r.views, 0)}
                  />
                </div>
              </div>
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                  Operating system
                </h3>
                <div className="mt-3">
                  <BreakdownList
                    rows={data.audience.os}
                    total={data.audience.os.reduce((n, r) => n + r.views, 0)}
                  />
                </div>
              </div>
            </div>
          ) : (
            <p className="mt-4 text-sm text-ink-400">No traffic recorded in this period yet.</p>
          )}
        </div>
      </div>

      {/* ── Article analytics ───────────────────────────────────────────── */}
      <div className={card}>
        <h2 className="font-display text-lg font-bold text-ink-950">Article analytics</h2>
        {data && data.articles.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px]">
              <thead>
                <tr>
                  <th className={th}>Article</th>
                  <th className={`${th} text-right`}>Views</th>
                  <th className={`${th} text-right`}>Readers</th>
                  <th className={`${th} text-right`}>Avg time</th>
                  <th className={`${th} text-right`}>Avg scroll</th>
                  <th className={`${th} text-right`}>Share</th>
                </tr>
              </thead>
              <tbody>
                {data.articles.map((a) => (
                  <tr key={a.slug} className="border-t border-ink-100">
                    <td className={td}>
                      <p className="font-medium">{a.title}</p>
                      <p className="text-[11px] capitalize text-ink-400">
                        /article/{a.slug} · {a.status}
                      </p>
                    </td>
                    <td className={`${td} text-right font-semibold`}>{a.views.toLocaleString()}</td>
                    <td className={`${td} text-right`}>{a.readers.toLocaleString()}</td>
                    <td className={`${td} text-right`}>{fmtSecs(a.avg_seconds)}</td>
                    <td className={`${td} text-right`}>{a.avg_scroll}%</td>
                    <td className={`${td} text-right text-ink-400`}>
                      {fmtPct((o?.pageviews ?? 0) > 0 ? a.views / (o?.pageviews ?? 1) : 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-4 text-sm text-ink-400">
            No article traffic recorded in this period yet. Open a published article on the public
            site — its views appear here within a minute.
          </p>
        )}
      </div>

      <p className="text-xs text-ink-400">
        Raw events are kept for 120 days (older ones are pruned automatically when this dashboard
        loads). Identities are salted hashes — analytics never stores raw visitor identifiers.
      </p>
    </div>
  );
}
