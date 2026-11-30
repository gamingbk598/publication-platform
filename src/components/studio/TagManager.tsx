import { useCallback, useEffect, useState, type FormEvent } from 'react';

/**
 * Tag management (editors + owner). Lists tags with usage counts, creates
 * new ones, renames (regenerating the slug) and deletes. Deleting a tag
 * detaches it from its articles; article content itself is never touched.
 */

interface Tag {
  id: string;
  name: string;
  slug: string;
  article_tags: { count: number }[];
}

const inputCls =
  'w-full rounded-card border border-ink-200 bg-paper px-3 py-2 text-sm outline-none focus:border-ink-400';
const labelCls = 'block text-sm font-medium text-ink-700';
const btnPrimary =
  'rounded-card bg-ink-950 px-4 py-2 text-sm font-semibold text-paper transition hover:bg-ink-800 disabled:opacity-50';

export default function TagManager() {
  const [tags, setTags] = useState<Tag[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [filter, setFilter] = useState('');

  const load = useCallback(async () => {
    const res = await fetch('/api/studio/tags');
    if (res.status === 401) {
      window.location.href = '/studio/login';
      return;
    }
    const data = await res.json();
    if (Array.isArray(data.tags)) setTags(data.tags);
    setLoaded(true);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    const res = await fetch('/api/studio/tags', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: newName }),
    });
    setBusy(false);
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Could not create the tag.');
      return;
    }
    setNewName('');
    setNotice(`Created #${data.tag.name}.`);
    load();
  }

  async function handleSaveEdit() {
    if (!editingId) return;
    setError(null);
    setBusy(true);
    const res = await fetch(`/api/studio/tags/${editingId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: editName }),
    });
    setBusy(false);
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Could not save.');
      return;
    }
    setEditingId(null);
    setNotice(`Renamed to #${data.tag.name}.`);
    load();
  }

  async function handleDelete(t: Tag) {
    const count = t.article_tags?.[0]?.count ?? 0;
    const message = count
      ? `Delete #${t.name}? It will be removed from ${count} article(s).`
      : `Delete #${t.name}?`;
    if (!window.confirm(message)) return;
    setError(null);
    const res = await fetch(`/api/studio/tags/${t.id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error ?? 'Could not delete.');
      return;
    }
    setNotice(`Deleted #${t.name}.`);
    load();
  }

  const visible = filter.trim()
    ? tags.filter((t) => t.name.toLowerCase().includes(filter.trim().toLowerCase()))
    : tags;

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

      <form
        onSubmit={handleCreate}
        className="space-y-4 rounded-card border border-ink-200 bg-white p-6"
      >
        <h2 className="font-display text-lg font-bold text-ink-950">Add a tag</h2>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-56">
            <label htmlFor="tag-name" className={labelCls}>
              Tag name
            </label>
            <input
              id="tag-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              maxLength={40}
              required
              placeholder="press-freedom"
              className={`mt-1 ${inputCls}`}
            />
          </div>
          <button type="submit" disabled={busy || !newName.trim()} className={btnPrimary}>
            Create tag
          </button>
        </div>
        <p className="text-xs text-ink-400">
          Authors can attach existing tags to articles; only editors create tags.
        </p>
      </form>

      <div className="rounded-card border border-ink-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-ink-950">
            Tags {loaded && <span className="text-sm font-normal text-ink-400">({tags.length})</span>}
          </h2>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter tags…"
            className="w-48 rounded-card border border-ink-200 bg-paper px-3 py-1.5 text-sm"
          />
        </div>
        {loaded && visible.length === 0 && (
          <p className="mt-3 text-sm text-ink-400">
            {filter.trim() ? 'No tags match that filter.' : 'No tags yet — create the first one above.'}
          </p>
        )}
        <ul className="mt-4 flex flex-wrap gap-2">
          {visible.map((t) => {
            const count = t.article_tags?.[0]?.count ?? 0;
            return (
              <li key={t.id}>
                {editingId === t.id ? (
                  <div className="flex items-center gap-1 rounded-card border border-ink-300 bg-white px-2 py-1">
                    <input
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      maxLength={40}
                      autoFocus
                      className="w-32 rounded bg-transparent px-1 py-0.5 text-sm outline-none"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveEdit();
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                    />
                    <button
                      type="button"
                      onClick={handleSaveEdit}
                      disabled={busy || !editName.trim()}
                      className="rounded px-1.5 py-0.5 text-xs font-semibold text-ink-700 hover:bg-ink-100"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="rounded px-1.5 py-0.5 text-xs text-ink-400 hover:bg-ink-100"
                    >
                      ✕
                    </button>
                  </div>
                ) : (
                  <div className="group flex items-center gap-1 rounded-full border border-ink-200 bg-paper pl-3 pr-1.5 py-1">
                    <span className="text-sm text-ink-800">#{t.name}</span>
                    <span className="text-xs text-ink-400">{count}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(t.id);
                        setEditName(t.name);
                      }}
                      title="Rename"
                      className="rounded-full px-1.5 py-0.5 text-xs text-ink-500 opacity-0 transition hover:bg-ink-100 group-hover:opacity-100"
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(t)}
                      title="Delete"
                      className="rounded-full px-1.5 py-0.5 text-xs text-accent-600 opacity-0 transition hover:bg-accent-50 group-hover:opacity-100"
                    >
                      Delete
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
