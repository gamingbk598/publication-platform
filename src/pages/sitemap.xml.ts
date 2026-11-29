import type { APIRoute } from 'astro';
import { getAuthors, getLatest, getCategories } from '../lib/data';
import { absoluteUrl, escapeXml } from '../lib/seo';

/**
 * Dynamic sitemap — regenerated on every request so new articles appear the
 * moment they are published (server output mode; Phase 7 may prerender it).
 * Lists static pages, topic pages, author pages and every published article.
 */

const STATIC_PATHS = [
  '/',
  '/articles',
  '/news',
  '/blogs',
  '/guides',
  '/reviews',
  '/opinions',
  '/analysis',
  '/search',
  '/topics',
  '/authors',
];

export const GET: APIRoute = async () => {
  const [articles, categories, authors] = await Promise.all([
    getLatest(1000),
    getCategories(),
    getAuthors(),
  ]);

  const entries: { path: string; lastmod?: string; changefreq: string; priority: string }[] = [
    ...STATIC_PATHS.map((path) => ({
      path,
      changefreq: path === '/' ? 'hourly' : 'daily',
      priority: path === '/' ? '1.0' : '0.7',
    })),
    ...categories.map((category) => ({
      path: `/topics/${category.slug}`,
      changefreq: 'daily',
      priority: '0.6',
    })),
    ...authors.map((author) => ({
      path: `/authors/${author.slug}`,
      changefreq: 'weekly',
      priority: '0.4',
    })),
    ...articles.map((article) => ({
      path: `/article/${article.slug}`,
      lastmod: article.updatedAt || article.publishedAt || undefined,
      changefreq: 'weekly',
      priority: '0.8',
    })),
  ];

  const urls = entries
    .map((entry) => {
      const lines = [
        `  <url>`,
        `    <loc>${escapeXml(absoluteUrl(entry.path))}</loc>`,
      ];
      if (entry.lastmod) {
        lines.push(`    <lastmod>${new Date(entry.lastmod).toISOString()}</lastmod>`);
      }
      lines.push(
        `    <changefreq>${entry.changefreq}</changefreq>`,
        `    <priority>${entry.priority}</priority>`,
        `  </url>`,
      );
      return lines.join('\n');
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;

  return new Response(xml, {
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
};
