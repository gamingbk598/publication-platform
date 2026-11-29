import type { APIRoute } from 'astro';
import { getLatest } from '../lib/data';
import { absoluteUrl, bodyToText, escapeXml, SITE_NAME, SITE_TAGLINE, siteUrl } from '../lib/seo';

/**
 * RSS 2.0 feed of the latest published articles. Full-text-ish description
 * (plain text of the body, capped) plus category and author metadata.
 */

const MAX_ITEMS = 20;
const DESCRIPTION_LIMIT = 480;

export const GET: APIRoute = async () => {
  const articles = (await getLatest(1000)).slice(0, MAX_ITEMS);
  const lastBuildDate = articles[0]?.publishedAt
    ? new Date(articles[0].publishedAt).toUTCString()
    : new Date().toUTCString();

  const items = articles
    .map((article) => {
      const link = absoluteUrl(`/article/${article.slug}`);
      const base = article.excerpt || article.subtitle || bodyToText(article) || article.title;
      const description =
        base.length > DESCRIPTION_LIMIT ? `${base.slice(0, DESCRIPTION_LIMIT)}…` : base;
      const pubDate = article.publishedAt ? new Date(article.publishedAt).toUTCString() : '';
      return [
        '    <item>',
        `      <title>${escapeXml(article.title)}</title>`,
        `      <link>${escapeXml(link)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
        ...(pubDate ? [`      <pubDate>${pubDate}</pubDate>`] : []),
        `      <description>${escapeXml(description)}</description>`,
        ...(article.category ? [`      <category>${escapeXml(article.category.name)}</category>`] : []),
        ...(article.author
          ? [
              `      <author>${escapeXml(`${article.author.name} (${absoluteUrl(`/authors/${article.author.slug}`)})`)}</author>`,
            ]
          : []),
        '    </item>',
      ].join('\n');
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(SITE_NAME)}</title>
    <link>${escapeXml(siteUrl())}</link>
    <description>${escapeXml(SITE_TAGLINE)}</description>
    <language>en</language>
    <lastBuildDate>${lastBuildDate}</lastBuildDate>
    <atom:link href="${escapeXml(absoluteUrl('/rss.xml'))}" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;

  return new Response(xml, {
    headers: {
      'content-type': 'application/rss+xml; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
};
