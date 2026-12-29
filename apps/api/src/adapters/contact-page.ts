import type { Page, PageQuery } from "@rjwilson/shared";

const MAX_PAGE = 50;

/**
 * Cursor is the last id the caller already has. The next page starts after it.
 * An unknown cursor reads from the start, matching a fresh admin request.
 */
export function pageById<T extends { id: string }>(
  items: readonly T[],
  page: PageQuery,
): Page<T> {
  const limit = Math.min(Math.max(page.limit || MAX_PAGE, 1), MAX_PAGE);
  const cursor = page.cursor ?? null;
  let start = 0;
  if (cursor) {
    const index = items.findIndex((item) => item.id === cursor);
    start = index === -1 ? 0 : index + 1;
  }
  const slice = items.slice(start, start + limit);
  const last = slice[slice.length - 1];
  const hasMore = start + slice.length < items.length;
  return {
    items: [...slice],
    nextCursor: hasMore && last ? last.id : null,
  };
}

export function queueLimit(limit: number): number {
  if (!Number.isFinite(limit) || limit < 1) return 1;
  return Math.min(Math.floor(limit), MAX_PAGE);
}
