import { useState, type FormEvent } from 'react';

/**
 * Site settings form (owner only). Edits the publication's identity —
 * name, tagline, description and social links — saved to site_settings
 * under the 'site' key. The public site reads these with fallbacks, so
 * the site can never render "blank" if something is missing.
 *
 * The Monetization card also manages the Google AdSense publisher ID and
 * the article ad-unit ID: empty = ads completely off, and the site re-reads
 * these on every request, so turning ads on/off needs no deploy.
 */

export interface SocialLink {
  label: string;
  url: string;
}

interface SiteValue {
  name: string;
  tagline: string;
  description: string;
  socials: SocialLink[];
  adsenseClient?: string;
  adsenseArticleSlot?: string;
}

const inputCls =
  'w-full rounded-card border border-ink-200 bg-paper px-3 py-2 text-sm outline-none focus:border-ink-400';
const labelCls = 'block text-sm font-medium text-ink-700';
const btnPrimary =
  'rounded-card bg-ink-950 px-4 py-2 text-sm font-semibold text-paper transition hover:bg-ink-800 disabled:opacity-50';

export default function SettingsForm({ initialSite }: { initialSite: SiteValue }) {
  const [name, setName] = useState(initialSite.name);
  const [tagline, setTagline] = useState(initialSite.tagline);
  const [description, setDescription] = useState(initialSite.description);
  const [socials, setSocials] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const s of initialSite.socials ?? []) map[s.label] = s.url;
    return map;
  });
  const [adsenseClient, setAdsenseClient] = useState(initialSite.adsenseClient ?? '');
  const [adsenseArticleSlot, setAdsenseArticleSlot] = useState(
    initialSite.adsenseArticleSlot ?? '',
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const SOCIAL_SLOTS = ['X / Twitter', 'Instagram', 'YouTube', 'LinkedIn'];

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!name.trim() || name.trim().length > 60) {
      setError('Site name must be 1–60 characters.');
      return;
    }

    const socialList = SOCIAL_SLOTS.map((label) => ({ label, url: (socials[label] ?? '').trim() }))
      .filter((s) => s.url.length > 0)
      .map((s) => ({ ...s, url: s.url.startsWith('https://') ? s.url : `https://${s.url}` }));

    const badUrl = socialList.find((s) => !/^https:\/\/.{3,300}$/.test(s.url));
    if (badUrl) {
      setError(`The ${badUrl.label} URL does not look valid.`);
      return;
    }

    // AdSense: normalized like the server does ("pub-…" → "ca-pub-…").
    let adsClient = adsenseClient.trim();
    if (adsClient.startsWith('pub-')) adsClient = `ca-${adsClient}`;
    if (adsClient && !/^ca-pub-\d{10,20}$/.test(adsClient)) {
      setError(
        'The AdSense publisher ID must look like ca-pub-1234567890123456 (from AdSense → Account → Settings).',
      );
      return;
    }
    const adsSlot = adsenseArticleSlot.trim();
    if (adsSlot && !/^\d{5,20}$/.test(adsSlot)) {
      setError('The ad-unit ID is the number alone (e.g. 1234567890) — no letters.');
      return;
    }

    setBusy(true);
    const res = await fetch('/api/studio/settings', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        site: {
          name: name.trim(),
          tagline: tagline.trim(),
          description: description.trim(),
          socials: socialList,
          adsenseClient: adsClient,
          adsenseArticleSlot: adsSlot,
        },
      }),
    });
    setBusy(false);
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Could not save.');
      return;
    }
    setNotice('Saved. The public site shows the new identity within a few minutes (edge cache).');
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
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

      <div className="space-y-4 rounded-card border border-ink-200 bg-white p-6">
        <h2 className="font-display text-lg font-bold text-ink-950">Site identity</h2>

        <div>
          <label htmlFor="set-name" className={labelCls}>
            Publication name
          </label>
          <input
            id="set-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            required
            className={`mt-1 ${inputCls} font-display text-lg`}
          />
          <p className="mt-1 text-xs text-ink-400">
            Shown in the header, footer, page titles and social share cards.
          </p>
        </div>

        <div>
          <label htmlFor="set-tagline" className={labelCls}>
            Tagline <span className="font-normal text-ink-400">(shown under the logo)</span>
          </label>
          <input
            id="set-tagline"
            value={tagline}
            onChange={(e) => setTagline(e.target.value)}
            maxLength={120}
            placeholder="A blogging and news channel"
            className={`mt-1 ${inputCls}`}
          />
        </div>

        <div>
          <label htmlFor="set-desc" className={labelCls}>
            Default description{' '}
            <span className="font-normal text-ink-400">(meta description for pages without one)</span>
          </label>
          <textarea
            id="set-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={300}
            rows={2}
            className={`mt-1 ${inputCls}`}
          />
        </div>
      </div>

      <div className="space-y-4 rounded-card border border-ink-200 bg-white p-6">
        <h2 className="font-display text-lg font-bold text-ink-950">Social links</h2>
        <p className="text-xs text-ink-400">
          Leave a field empty to hide that link. Shown in the site footer.
        </p>
        {SOCIAL_SLOTS.map((slot) => (
          <div key={slot}>
            <label htmlFor={`social-${slot}`} className={labelCls}>
              {slot}
            </label>
            <input
              id={`social-${slot}`}
              value={socials[slot] ?? ''}
              onChange={(e) => setSocials({ ...socials, [slot]: e.target.value })}
              maxLength={300}
              placeholder="https://…"
              className={`mt-1 ${inputCls}`}
            />
          </div>
        ))}
      </div>

      <div className="space-y-4 rounded-card border border-ink-200 bg-white p-6">
        <h2 className="font-display text-lg font-bold text-ink-950">Monetization — Google AdSense</h2>
        <p className="text-xs text-ink-400">
          After AdSense approves your site, paste the IDs here — the ad code loads
          automatically, /ads.txt is served for you, and clearing the fields turns
          ads off again. No redeploy needed.
        </p>

        <div>
          <label htmlFor="set-adsense-client" className={labelCls}>
            AdSense publisher ID
          </label>
          <input
            id="set-adsense-client"
            value={adsenseClient}
            onChange={(e) => setAdsenseClient(e.target.value)}
            maxLength={30}
            placeholder="ca-pub-1234567890123456"
            className={`mt-1 ${inputCls} font-mono`}
          />
          <p className="mt-1 text-xs text-ink-400">
            From AdSense → Account → Settings ("Publisher ID"). Leaving this empty keeps the site ad-free.
          </p>
        </div>

        <div>
          <label htmlFor="set-adsense-slot" className={labelCls}>
            Article ad-unit ID <span className="font-normal text-ink-400">(optional)</span>
          </label>
          <input
            id="set-adsense-slot"
            value={adsenseArticleSlot}
            onChange={(e) => setAdsenseArticleSlot(e.target.value)}
            maxLength={20}
            placeholder="1234567890"
            className={`mt-1 ${inputCls} font-mono`}
          />
          <p className="mt-1 text-xs text-ink-400">
            Create a Display ad unit in AdSense → Ads → By ad unit, then paste its
            numeric ID here — it renders after each article's text. Empty = rely on
            Auto ads only.
          </p>
        </div>
      </div>

      <button type="submit" disabled={busy} className={btnPrimary}>
        {busy ? 'Saving…' : 'Save settings'}
      </button>
    </form>
  );
}
