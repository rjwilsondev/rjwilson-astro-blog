import type { Page, PageQuery } from "@rjwilson/shared";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

export function clampPageLimit(limit: number | undefined): number {
  if (!limit || !Number.isFinite(limit)) return DEFAULT_LIMIT;
  return Math.min(Math.max(Math.trunc(limit), 1), MAX_LIMIT);
}

/**
 * Cursor is the last id the client already has. The next page starts after it.
 * An unknown cursor restarts at the beginning.
 */
export function slicePage<T extends { id: string }>(
  items: readonly T[],
  page: PageQuery,
): Page<T> {
  const limit = clampPageLimit(page.limit);
  let start = 0;
  if (page.cursor) {
    const index = items.findIndex((item) => item.id === page.cursor);
    start = index === -1 ? 0 : index + 1;
  }
  const slice = items.slice(start, start + limit);
  const last = slice.at(-1);
  const hasMore = start + limit < items.length;
  return {
    items: [...slice],
    nextCursor: hasMore && last ? last.id : null,
  };
}

export function readPageQuery(source: {
  limit?: string | undefined;
  cursor?: string | undefined;
}): PageQuery {
  const parsed =
    source.limit === undefined ? DEFAULT_LIMIT : Number(source.limit);
  const cursor = source.cursor?.trim() || null;
  return {
    limit: clampPageLimit(Number.isFinite(parsed) ? parsed : DEFAULT_LIMIT),
    cursor: cursor && cursor.length <= 64 ? cursor : null,
  };
}
