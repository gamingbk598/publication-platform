import { useCallback, useEffect, useState, type FormEvent } from 'react';

/**
 * Category management (editors + owner). Lists categories with article
 * counts, and supports creating, editing (name, slug, description, SEO
 * fields, order, active flag) and deleting. All actions go through
 * /api/studio/categories — RLS is the final wall, as always.
 */

interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  seo_title: string | null;
  seo_description: string | null;
  display_order: number;
  is_active: boolean;
  articles: { count: number }[];
}

const inputCls =
  'w-full rounded-card border border-ink-200 bg-paper px-3 py-2 text-sm outline-none focus:border-ink-400';
const labelCls = 'block text-sm font-medium text-ink-700';
const btnPrimary =
  'rounded-card bg-ink-950 px-4 py-2 text-sm font-semibold text-paper transition hover:bg-ink-800 disabled:opacity-50';
const btnGhost =
  'rounded-card border border-ink-300 bg-white px-4 py-2 text-sm font-semibold text-ink-700 transition hover:bg-ink-100 disabled:opacity-50';

export default function CategoryManager() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [busy, setBusy] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [edit, setEdit] = useState({
    name: '',
    slug: '',
    description: '',
    seo_title: '',
    seo_description: '',
    display_order: 0,
    is_active: true,
  });

  const load = useCallback(async () => {
    const res = await fetch('/api/studio/categories');
    if (res.status === 401) {
      window.location.href = '/studio/login';
      return;
    }
    const data = await res.json();
    if (Array.isArray(data.categories)) setCategories(data.categories);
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
    const res = await fetch('/api/studio/categories', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: newName, description: newDescription }),
    });
    setBusy(false);
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Could not create the category.');
      return;
    }
    setNewName('');
    setNewDescription('');
    setNotice(`Created “${data.category.name}”.`);
    load();
  }

  function startEdit(c: Category) {
    setEditingId(c.id);
    setEdit({
      name: c.name,
      slug: c.slug,
      description: c.description ?? '',
      seo_title: c.seo_title ?? '',
      seo_description: c.seo_description ?? '',
      display_order: c.display_order,
      is_active: c.is_active,
    });
  }

  async function handleSaveEdit() {
    if (!editingId) return;
    setError(null);
    setBusy(true);
    const res = await fetch(`/api/studio/categories/${editingId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(edit),
    });
    setBusy(false);
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Could not save.');
      return;
    }
    setEditingId(null);
    setNotice(`Saved “${data.category.name}”.`);
    load();
  }

  async function handleDelete(c: Category) {
    const count = c.articles?.[0]?.count ?? 0;
    const message = count
      ? `Delete “${c.name}”? Its ${count} article(s) stay — they just lose this category.`
      : `Delete “${c.name}”?`;
    if (!window.confirm(message)) return;
    setError(null);
    const res = await fetch(`/api/studio/categories/${c.id}`, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error ?? 'Could not delete.');
      return;
    }
    setNotice(`Deleted “${c.name}”.`);
    load();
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

      {/* Create */}
      <form
        onSubmit={handleCreate}
        className="space-y-4 rounded-card border border-ink-200 bg-white p-6"
      >
        <h2 className="font-display text-lg font-bold text-ink-950">Add a category</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="cat-name" className={labelCls}>
              Name
            </label>
            <input
              id="cat-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              maxLength={60}
              required
              placeholder="Artificial Intelligence"
              className={`mt-1 ${inputCls}`}
            />
          </div>
          <div>
            <label htmlFor="cat-desc" className={labelCls}>
              Description <span className="font-normal text-ink-400">(optional)</span>
            </label>
            <input
              id="cat-desc"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              maxLength={500}
              placeholder="What belongs in this section"
              className={`mt-1 ${inputCls}`}
            />
          </div>
        </div>
        <p className="text-xs text-ink-400">
          The URL slug is generated from the name (e.g. <code>artificial-intelligence</code>).
        </p>
        <button type="submit" disabled={busy || !newName.trim()} className={btnPrimary}>
          Create category
        </button>
      </form>

      {/* List */}
      <div className="rounded-card border border-ink-200 bg-white p-6">
        <h2 className="font-display text-lg font-bold text-ink-950">
          Categories {loaded && <span className="text-sm font-normal text-ink-400">({categories.length})</span>}
        </h2>
        {loaded && categories.length === 0 && (
          <p className="mt-3 text-sm text-ink-400">No categories yet — add the first one above.</p>
        )}
        <ul className="mt-4 divide-y divide-ink-100">
          {categories.map((c) => (
            <li key={c.id} className="py-4">
              {editingId === c.id ? (
                <div className="space-y-3">
                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <label className={labelCls}>Name</label>
                      <input
                        value={edit.name}
                        onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                        maxLength={60}
                        className={`mt-1 ${inputCls}`}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>Slug</label>
                      <input
                        value={edit.slug}
                        onChange={(e) => setEdit({ ...edit, slug: e.target.value })}
                        className={`mt-1 ${inputCls} font-mono text-xs`}
                      />
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>Description</label>
                    <input
                      value={edit.description}
                      onChange={(e) => setEdit({ ...edit, description: e.target.value })}
                      maxLength={500}
                      className={`mt-1 ${inputCls}`}
                    />
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <label className={labelCls}>SEO title</label>
                      <input
                        value={edit.seo_title}
                        onChange={(e) => setEdit({ ...edit, seo_title: e.target.value })}
                        maxLength={100}
                        placeholder="(uses the name if empty)"
                        className={`mt-1 ${inputCls}`}
                      />
                    </div>
                    <div>
                      <label className={labelCls}>SEO description</label>
                      <input
                        value={edit.seo_description}
                        onChange={(e) => setEdit({ ...edit, seo_description: e.target.value })}
                        maxLength={200}
                        placeholder="(uses the description if empty)"
                        className={`mt-1 ${inputCls}`}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-end gap-4">
                    <div>
                      <label className={labelCls}>Display order</label>
                      <input
                        type="number"
                        min={0}
                        max={999}
                        value={edit.display_order}
                        onChange={(e) => setEdit({ ...edit, display_order: Number(e.target.value) })}
                        className="mt-1 w-24 rounded-card border border-ink-200 bg-paper px-3 py-2 text-sm"
                      />
                    </div>
                    <label className="flex items-center gap-2 pb-2 text-sm text-ink-700">
                      <input
                        type="checkbox"
                        checked={edit.is_active}
                        onChange={(e) => setEdit({ ...edit, is_active: e.target.checked })}
                      />
                      Visible on the site
                    </label>
                    <div className="ml-auto flex gap-2 pb-1">
                      <button type="button" onClick={() => setEditingId(null)} className={btnGhost}>
                        Cancel
                      </button>
                      <button type="button" onClick={handleSaveEdit} disabled={busy} className={btnPrimary}>
                        Save
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-sm font-semibold text-ink-900">
                      {c.name}
                      {!c.is_active && (
                        <span className="rounded-full bg-ink-100 px-2 py-0.5 text-xs text-ink-500">
                          hidden
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-400">
                      /topics/{c.slug} · {c.articles?.[0]?.count ?? 0} article(s)
                      {c.display_order ? ` · order ${c.display_order}` : ''}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => startEdit(c)}
                      className="rounded-card border border-ink-300 bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 transition hover:bg-ink-100"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(c)}
                      className="rounded-card border border-accent-300 bg-white px-3 py-1.5 text-xs font-semibold text-accent-700 transition hover:bg-accent-50"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
