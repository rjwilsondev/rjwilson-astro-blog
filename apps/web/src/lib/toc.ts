/** A heading from `render(post).headings`. */
export type TocHeading = {
  depth: number;
  slug: string;
  text: string;
};

export type TocItem = {
  /** `2` is an h2, `3` is an h3. Deeper and shallower headings are omitted. */
  depth: 2 | 3;
  slug: string;
  text: string;
  children: TocItem[];
};

const minDepth = 2;
const maxDepth = 3;

/**
 * Headings to show in a table of contents.
 * Keeps h2 and h3, in source order. An h3 nests under the h2 before it.
 * An h3 that appears before any h2 stays at the top level.
 */
export function tableOfContents(headings: readonly TocHeading[]): TocItem[] {
  const items: TocItem[] = [];
  let section: TocItem | undefined;

  for (const heading of headings) {
    const item = toItem(heading);
    if (!item) continue;

    if (item.depth === 2) {
      items.push(item);
      section = item;
      continue;
    }

    if (section) {
      section.children.push(item);
    } else {
      items.push(item);
    }
  }

  return items;
}

/** Fragment href for a heading slug. */
export function headingHref(slug: string): string {
  return `#${encodeURIComponent(slug)}`;
}

function toItem(heading: TocHeading): TocItem | undefined {
  if (!Number.isInteger(heading.depth)) return undefined;
  if (heading.depth < minDepth || heading.depth > maxDepth) return undefined;
  if (typeof heading.slug !== "string" || typeof heading.text !== "string") {
    return undefined;
  }

  const slug = heading.slug.trim();
  const text = heading.text.replace(/\s+/g, " ").trim();
  if (!slug || !text) return undefined;

  return {
    depth: heading.depth as 2 | 3,
    slug,
    text,
    children: [],
  };
}
