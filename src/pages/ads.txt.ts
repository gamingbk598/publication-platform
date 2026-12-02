import type { APIRoute } from 'astro';
import { getSiteSettings } from '../lib/site-settings';

/**
 * ads.txt — the IAB authorized-sellers file Google AdSense expects at the
 * site root. Generated from the live site settings, so it is always in
 * sync with the publisher ID pasted in /studio/settings:
 *
 *   - AdSense not configured yet  → an explanatory comment (Google only
 *     checks this file after your account is approved, so a placeholder
 *     is harmless).
 *   - Publisher ID set            → the one authorized-seller line Google
 *     asks for ("pub-…" is the client ID without the "ca-" prefix).
 *
 * Never throws: any settings failure falls back to the comment body — a
 * broken settings read must never 500 the ads.txt URL.
 */

export const GET: APIRoute = async () => {
  const site = await getSiteSettings();
  const pubId = site.adsenseClient.replace(/^ca-/, '');

  const body = site.adsenseClient
    ? `google.com, ${pubId}, DIRECT, f08c47fec0942fa0\n`
    : '# ads.txt placeholder — add your AdSense publisher ID under\n' +
      '# /studio/settings (Monetization) once AdSense approves this site,\n' +
      '# and this file will list it here automatically.\n';

  return new Response(body, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
};
