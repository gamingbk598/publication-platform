/**
 * Core domain types. In Phase 3 these become the shapes returned from
 * Supabase; the sample-data module implements the same interfaces, so
 * components will not need to change when the real database arrives.
 */

export type ContentType =
  | 'news'
  | 'article'
  | 'blog'
  | 'opinion'
  | 'analysis'
  | 'guide'
  | 'review'
  | 'interview'
  | 'explainer';

export type ArticleStatus =
  | 'draft'
  | 'submitted'
  | 'in_review'
  | 'changes_requested'
  | 'approved'
  | 'scheduled'
  | 'published'
  | 'rejected'
  | 'archived';

export type UserRole = 'owner' | 'editor' | 'author';

/**
 * Rich-text body stored as an ordered list of typed blocks.
 * This mirrors the Tiptap JSON approach agreed in the plan: structured
 * content in PostgreSQL, rendered through a validated renderer — never raw
 * HTML.
 */
export type ContentBlock =
  | { type: 'heading'; level: 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'quote'; text: string; attribution?: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'code'; language: string; code: string }
  | { type: 'image'; url?: string; caption?: string };

export interface Author {
  id: string;
  name: string;
  slug: string;
  role: UserRole;
  title: string;
  bio: string;
  expertise: string[];
  joinedAt: string;
  socials: { label: string; url: string }[];
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  /** Tailwind gradient classes for the placeholder shown when an article
   *  has no uploaded image yet. */
  placeholderGradient: string;
}

/** An image from the media library (Supabase Storage + public.media row). */
export interface ArticleImage {
  id: string;
  url: string;
  altText: string;
}

export interface Article {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  excerpt: string;
  contentType: ContentType;
  categorySlug: string;
  tagSlugs: string[];
  authorId: string;
  status: ArticleStatus;
  featured: boolean;
  editorsPick: boolean;
  breaking: boolean;
  publishedAt: string;
  updatedAt?: string;
  readingMinutes: number;
  body: ContentBlock[];
  /** Caption shown under the hero image (articles.image_caption). */
  imageCaption?: string;
  /** Uploaded hero image, resolved from articles.featured_image_id. */
  featuredImage?: ArticleImage | null;
  /** Optional reader poll (one per article; migration 0007). Set only
   *  when the article has one — the live state (counts, own vote) is loaded
   *  by the poll island via /api/polls/state. */
  poll?: {
    id: string;
    question: string;
    options: { id: string; label: string }[];
  };
  /** News-specific fields (Phase 6 expands these). */
  news?: {
    eventDate?: string;
    location?: string;
    sources: { name: string; url?: string }[];
  };
  /**
   * Resolved relations. The data layer (lib/data.ts) attaches these so that
   * cards and pages never need a second lookup — they arrive in the same
   * joined query from Supabase (or from the in-memory sample data).
   */
  category?: Category | null;
  author?: Author | null;
}

export type ArticleWithRelations = Article & {
  category: Category | null;
  author: Author | null;
};

export interface Tag {
  slug: string;
  name: string;
}
