import type { APIRoute } from 'astro';
import { absoluteUrl } from '../lib/seo';

/**
 * robots.txt — everything public is crawlable; the studio dashboard and API
 * routes are kept out of search indexes.
 */

export const GET: APIRoute = async () => {
  const body = `User-agent: *
Allow: /
Disallow: /studio
Disallow: /api/

Sitemap: ${absoluteUrl('/sitemap.xml')}
`;

  return new Response(body, {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=86400',
    },
  });
};
