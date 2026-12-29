import type { Page, PageQuery } from "@rjwilson/shared";

const MAX_PAGE = 50;

export function paginate<T extends { id: string }>(
  items: readonly T[],
  page: PageQuery,
): Page<T> {
  const limit = Math.min(Math.max(page.limit || MAX_PAGE, 1), MAX_PAGE);
  const cursor = page.cursor ?? null;
  const start = cursor
    ? Math.max(items.findIndex((item) => item.id === cursor) + 1, 0)
    : 0;
  const slice = items.slice(start, start + limit);
  const next = items[start + limit];
  return { items: [...slice], nextCursor: next ? next.id : null };
}
