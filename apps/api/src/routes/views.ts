import { postSlugSchema, utcDateString } from "@rjwilson/shared";
import type { ViewCount } from "@rjwilson/shared";
import { Hono } from "hono";
import type { Context } from "hono";
import { createD1Repositories } from "../adapters/create-repositories.ts";
import { ApiError } from "../lib/errors.ts";
import { isViewsEnabled } from "../lib/flags.ts";
import { NO_STORE, PUBLIC_CACHE_CONTROL } from "../lib/http.ts";
import { isKnownPostSlug } from "../lib/known-posts.ts";
import { repositories } from "../lib/repos.ts";
import { isUncountedViewRequest } from "../lib/view-request.ts";
import { visitorKeyFromRequest } from "../lib/visitor.ts";
import { rateLimit } from "../middleware/ratelimit.ts";
import { fieldErrors } from "../middleware/validate.ts";
import type { AppEnv } from "../types.ts";

/** One indexed read, and under D1's bound-parameter cap. */
const MAX_VIEW_SLUGS = 40;

export const viewsRoutes = new Hono<AppEnv>();

viewsRoutes.get("/views", async (c) => {
  const slugs = parseSlugList(c.req.query("slugs"));
  const counts = await repositories(c).views.getMany(slugs);
  return jsonCount(c, counts);
});

viewsRoutes.get("/views/:slug", async (c) => {
  const slug = requirePostSlug(c.req.param("slug"), "slug");
  const count = await repositories(c).views.get(slug);
  return jsonCount(c, count);
});

viewsRoutes.post("/views/:slug", rateLimit("RL_WRITE"), async (c) => {
  if (!isViewsEnabled(c.env.VIEWS_ENABLED)) {
    throw new ApiError(
      503,
      "service_unavailable",
      "Page view recording is disabled.",
    );
  }
  const slug = requirePostSlug(c.req.param("slug"), "slug");
  const repos = repositories(c);
  c.header("Cache-Control", NO_STORE);
  if (isUncountedViewRequest(c.req.raw)) {
    return c.json(await repos.views.get(slug));
  }
  const visitor = await visitorKeyFromRequest(
    c.req.raw,
    c.env.VISITOR_HASH_SECRET,
  );
  const count = await repos.views.record({
    postSlug: slug,
    visitorHash: visitor.key,
    utcDate: utcDateString(),
  });
  return c.json(count);
});

export async function viewsScheduled(
  env: Env,
  event: ScheduledController,
): Promise<void> {
  if (!env.DB) return;
  const cutoff = utcDateString(new Date(event.scheduledTime));
  await createD1Repositories(env.DB).views.purgeDailyUniquesBefore(cutoff);
}

function jsonCount(
  c: Context<AppEnv>,
  body: ViewCount | ViewCount[],
): Response {
  c.header("Cache-Control", PUBLIC_CACHE_CONTROL);
  return c.json(body);
}

function requirePostSlug(value: string, path: string): string {
  const parsed = postSlugSchema.safeParse(value);
  if (!parsed.success) {
    throw new ApiError(
      400,
      "validation_error",
      "Request validation failed.",
      fieldErrors(parsed.error.issues).map((issue) => ({
        path: issue.path === "(root)" ? path : `${path}.${issue.path}`,
        message: issue.message,
      })),
    );
  }
  if (!isKnownPostSlug(parsed.data)) {
    throw new ApiError(404, "not_found", "Post not found.");
  }
  return parsed.data;
}

function parseSlugList(raw: string | undefined): string[] {
  if (!raw?.trim()) return [];
  const parts = raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length > MAX_VIEW_SLUGS) {
    throw new ApiError(400, "validation_error", "Request validation failed.", [
      {
        path: "slugs",
        message: `Send at most ${MAX_VIEW_SLUGS} slugs.`,
      },
    ]);
  }
  const slugs: string[] = [];
  const seen = new Set<string>();
  for (const [index, part] of parts.entries()) {
    const slug = requirePostSlug(part, `slugs.${index}`);
    if (seen.has(slug)) continue;
    seen.add(slug);
    slugs.push(slug);
  }
  return slugs;
}
