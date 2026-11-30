/**
 * Shared slug helper — turns a human name ("Artificial Intelligence!")
 * into a URL-safe slug ("artificial-intelligence").
 *
 * Matches the database constraint `slug ~ '^[a-z0-9-]{1,60}$'` used by
 * categories and tags.
 */
export function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) ?? ''
  );
}

/** True when the value satisfies the shared slug constraint. */
export function isValidSlug(value: string): boolean {
  return /^[a-z0-9-]{1,60}$/.test(value);
}
