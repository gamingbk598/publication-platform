import { useCallback, useEffect, useState } from 'react';

/**
 * Media library browser. Searchable grid of every uploaded image with
 * inline alt-text / caption editing and (for editors+) deletion. Authors
 * browse and edit their own images; deleting any image is editor+ only,
 * and images still used as an article hero are protected.
 */

interface MediaItem {
  id: string;
  url: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  alt_text: string | null;
  caption: string | null;
  created_at: string;
  uploaded_by: { display_name: string } | null;
}

const inputCls =
  'w-full rounded-card border border-ink-200 bg-paper px-3 py-2 text-sm outline-none focus:border-ink-400';
const btnPrimary =
  'rounded-card bg-ink-950 px-4 py-2 text-sm font-semibold text-paper transition hover:bg-ink-800 disabled:opacity-50';
const btnGhost =
  'rounded-card border border-ink-300 bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 transition hover:bg-ink-100 disabled:opacity-50';

function formatSize(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export default function MediaLibrary({ canDelete }: { canDelete: boolean }) {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<MediaItem | null>(null);
  const [editAlt, setEditAlt] = useState('');
  const [editCaption, setEditCaption] = useState('');

  const PAGE = 24;

  const load = useCallback(
    async (nextOffset: number, q: string) => {
      const params = new URLSearchParams({ offset: String(nextOffset), limit: String(PAGE) });
      if (q.trim()) params.set('q', q.trim());
      const res = await fetch(`/api/studio/media?${params}`);
      if (res.status === 401) {
        window.location.href = '/studio/login';
        return;
      }
      const data = await res.json();
      if (Array.isArray(data.media)) {
        setItems((prev) => (nextOffset === 0 ? data.media : [...prev, ...data.media]));
        setTotal(data.total ?? data.media.length);
      }
      setLoaded(true);
    },
    [],
  );

  useEffect(() => {
    load(0, '');
  }, [load]);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setOffset(0);
    setError(null);
    load(0, search);
  }

  function startEdit(m: MediaItem) {
    setEditing(m);
    setEditAlt(m.alt_text ?? '');
    setEditCaption(m.caption ?? '');
  }

  async function handleSaveEdit() {
    if (!editing) return;
    setError(null);
    setBusy(true);
    const res = await fetch(`/api/studio/media/${editing.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ altText: editAlt, caption: editCaption }),
    });
    setBusy(false);
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Could not save.');
      return;
    }
    setItems((prev) =>
      prev.map((m) =>
        m.id === editing.id
          ? { ...m, alt_text: data.media.alt_text, caption: data.media.caption }
          : m,
      ),
    );
    setEditing(null);
    setNotice('Saved.');
  }

  async function handleDelete(m: MediaItem) {
    if (!window.confirm(`Delete “${m.file_name}” from the library? This cannot be undone.`)) return;
    setError(null);
    const res = await fetch(`/api/studio/media/${m.id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error ?? 'Could not delete.');
      return;
    }
    setItems((prev) => prev.filter((x) => x.id !== m.id));
    setTotal((t) => Math.max(0, t - 1));
    setNotice(`Deleted “${m.file_name}”.`);
  }

  return (
    <div className="space-y-6">
      {error && (
        <p className="rounded-card border border-accent-200 bg-accent-50 px-3 py-2 text-sm text-accent-800">
          {error}
        </p>
      )}
      {notice && (
        <p className="rounded-card border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
          {notice}
        </p>
      )}

      <form onSubmit={handleSearch} className="flex flex-wrap gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by filename or alt text…"
          className="max-w-md flex-1 rounded-card border border-ink-200 bg-white px-3 py-2 text-sm"
        />
        <button type="submit" className={btnGhost}>
          Search
        </button>
      </form>

      {loaded && items.length === 0 && (
        <p className="rounded-card border border-dashed border-ink-200 bg-white px-4 py-10 text-center text-sm text-ink-400">
          The library is empty. Images uploaded while editing articles appear here.
        </p>
      )}

      {items.length > 0 && (
        <p className="text-xs text-ink-400">
          Showing {items.length} of {total} image{total === 1 ? '' : 's'}
        </p>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
        {items.map((m) => (
          <figure
            key={m.id}
            className={`rounded-card border bg-white p-2 ${
              editing?.id === m.id ? 'border-ink-400' : 'border-ink-200'
            }`}
          >
            <img
              src={m.url}
              alt={m.alt_text || m.file_name}
              loading="lazy"
              className="aspect-video w-full rounded-card object-cover"
            />
            <figcaption className="mt-2 space-y-1">
              <p className="truncate text-xs font-medium text-ink-800" title={m.file_name}>
                {m.file_name}
              </p>
              <p className="text-[11px] text-ink-400">
                {formatSize(m.size_bytes)}
                {m.uploaded_by?.display_name ? ` · ${m.uploaded_by.display_name}` : ''}
              </p>
              <p className="truncate text-[11px] text-ink-400" title={m.alt_text}>
                alt: {m.alt_text || '—'}
              </p>
              {editing?.id === m.id ? (
                <div className="space-y-2 pt-1">
                  <input
                    value={editAlt}
                    onChange={(e) => setEditAlt(e.target.value)}
                    maxLength={500}
                    placeholder="Alt text (describe the image)"
                    className={inputCls}
                  />
                  <input
                    value={editCaption}
                    onChange={(e) => setEditCaption(e.target.value)}
                    maxLength={300}
                    placeholder="Caption (optional)"
                    className={inputCls}
                  />
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={handleSaveEdit}
                      disabled={busy}
                      className="flex-1 rounded-card bg-ink-950 px-2 py-1.5 text-xs font-semibold text-paper transition hover:bg-ink-800 disabled:opacity-50"
                    >
                      Save
                    </button>
                    <button type="button" onClick={() => setEditing(null)} className={btnGhost}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex gap-1 pt-1">
                  <button type="button" onClick={() => startEdit(m)} className={`${btnGhost} flex-1`}>
                    Edit
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => handleDelete(m)}
                      className="rounded-card border border-accent-300 bg-white px-3 py-1.5 text-xs font-semibold text-accent-700 transition hover:bg-accent-50"
                    >
                      Delete
                    </button>
                  )}
                </div>
              )}
            </figcaption>
          </figure>
        ))}
      </div>

      {items.length < total && (
        <button
          type="button"
          onClick={() => {
            const next = offset + PAGE;
            setOffset(next);
            load(next, search);
          }}
          className={btnPrimary}
        >
          Load more
        </button>
      )}
    </div>
  );
}
