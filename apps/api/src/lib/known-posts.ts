import { postSlugSchema } from "@rjwilson/shared";

/**
 * Blog collection ids (`post.id`). View rows are keyed by these slugs.
 * Add a slug when a post file is added. Renaming a file orphans the old count.
 */
export const KNOWN_POST_SLUGS: readonly string[] = ["welcome-to-my-blog"];

const knownPostSlugs = new Set(KNOWN_POST_SLUGS);

export function isKnownPostSlug(slug: string): boolean {
  return knownPostSlugs.has(slug);
}

export function assertKnownPostList(): void {
  const seen = new Set<string>();
  for (const slug of KNOWN_POST_SLUGS) {
    postSlugSchema.parse(slug);
    if (seen.has(slug)) {
      throw new Error(`Duplicate known post slug: ${slug}`);
    }
    seen.add(slug);
  }
}
