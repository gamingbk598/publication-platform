/**
 * SEO helpers — canonical URLs, XML escaping and schema.org JSON-LD builders.
 *
 * The canonical site URL resolution order is:
 *   1. PUBLIC_SITE_URL env var (set it in .env — use the production domain
 *      once Cloudflare assigns one in Phase 6).
 *   2. The `site` value from astro.config.mjs (skipped while it is still a
 *      placeholder ending in `example.workers.dev`).
 *   3. http://localhost:4321 (local development).
 *
 * JSON-LD builders return plain objects; PublicLayout serialises them with
 * `set:html` into <script type="application/ld+json"> tags.
 */

import type { ArticleWithRelations, Author } from '../types/article';

export const SITE_NAME = 'Did You Hear?';
export const SITE_TAGLINE =
  'A blogging and news channel — stories you will actually want to talk about.';

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/** Canonical origin for every absolute URL the site emits. */
export function siteUrl(): string {
  const fromEnv = (import.meta.env.PUBLIC_SITE_URL as string | undefined)?.trim();
  if (fromEnv) return stripTrailingSlash(fromEnv);
  const configured = (import.meta.env.SITE as string | undefined)?.trim();
  if (configured && !configured.includes('example.')) return stripTrailingSlash(configured);
  return 'http://localhost:4321';
}

/** Absolute URL for a site path (pass a path starting with '/'). */
export function absoluteUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  return `${siteUrl()}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Escape text for safe inclusion in XML documents (sitemap, RSS). */
export function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/** Plain-text rendering of a content block body, for RSS descriptions. */
export function bodyToText(article: ArticleWithRelations): string {
  return article.body
    .map((block) => {
      switch (block.type) {
        case 'paragraph':
        case 'heading':
        case 'quote':
          return block.text;
        case 'list':
          return block.items.join(' ');
        default:
          return '';
      }
    })
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ── JSON-LD builders ───────────────────────────────────────────────────────

/**
 * Organization entity. `siteName` comes from /studio/settings (owner-editable)
 * with a safe fallback to the hard-coded default.
 */
export function organizationJsonLd(siteName: string = SITE_NAME) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: siteName,
    url: siteUrl(),
    description: SITE_TAGLINE,
  };
}

/** WebSite entity with a SearchAction — enables sitelinks searchbox. */
export function websiteJsonLd(siteName: string = SITE_NAME) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: siteName,
    url: siteUrl(),
    description: SITE_TAGLINE,
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${siteUrl()}/search?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };
}

/**
 * Article structured data. Uses NewsArticle for news content and
 * BlogPosting for everything else (guides, blogs, opinions…), as
 * recommended by Google's article structured data docs.
 * Images are omitted until the media library (Phase 8) provides real ones.
 */
export function articleJsonLd(article: ArticleWithRelations) {
  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': article.contentType === 'news' ? 'NewsArticle' : 'BlogPosting',
    headline: article.title,
    description: article.excerpt || article.subtitle,
    datePublished: article.publishedAt || undefined,
    dateModified: article.updatedAt || article.publishedAt || undefined,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': absoluteUrl(`/article/${article.slug}`),
    },
    articleSection: article.category?.name || undefined,
    wordCount: bodyToText(article).split(/\s+/).filter(Boolean).length,
    inLanguage: 'en',
  };
  if (article.author) {
    jsonLd.author = {
      '@type': 'Person',
      name: article.author.name,
      url: absoluteUrl(`/authors/${article.author.slug}`),
    };
  }
  jsonLd.publisher = {
    '@type': 'Organization',
    name: SITE_NAME,
    url: siteUrl(),
  };
  // News articles may carry reporting metadata.
  if (article.contentType === 'news' && article.news) {
    if (article.news.location) jsonLd.locationCreated = article.news.location;
    if (article.news.eventDate) jsonLd.dateModified = article.updatedAt || article.news.eventDate;
  }
  // Strip undefined values so the serialised JSON stays clean.
  return JSON.parse(JSON.stringify(jsonLd));
}

/** Breadcrumb trail: [{ name, path }] → BreadcrumbList. */
export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

/** Author profile page → Person + profile page URL. */
export function personJsonLd(author: Author) {
  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: author.name,
    url: absoluteUrl(`/authors/${author.slug}`),
    description: author.bio || undefined,
    jobTitle: author.title || undefined,
    knowsAbout: author.expertise.length > 0 ? author.expertise : undefined,
  };
  if (author.socials.length > 0) {
    jsonLd.sameAs = author.socials
      .map((s) => s.url)
      .filter((u): u is string => typeof u === 'string' && u.length > 0);
  }
  return JSON.parse(JSON.stringify(jsonLd));
}
