/** Browser cache for public, non-personalized GETs. POSTs are never cached. */
export const PUBLIC_CACHE_CONTROL =
  "public, max-age=30, stale-while-revalidate=30";

export const NO_STORE = "no-store";

export const MAX_BODY_BYTES = 16 * 1024;
