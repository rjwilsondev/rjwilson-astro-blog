import { Hono } from "hono";
import { ApiError } from "../lib/errors.ts";
import { isViewsEnabled } from "../lib/flags.ts";
import type { AppEnv } from "../types.ts";
import { notImplemented } from "./not-implemented.ts";

export const viewsRoutes = new Hono<AppEnv>();

viewsRoutes.get("/views", () => notImplemented("Page views"));
viewsRoutes.get("/views/:slug", () => notImplemented("Page views"));

viewsRoutes.post("/views/:slug", (c) => {
  if (!isViewsEnabled(c.env.VIEWS_ENABLED)) {
    throw new ApiError(
      503,
      "service_unavailable",
      "Page view recording is disabled.",
    );
  }
  notImplemented("Page views");
});

export async function viewsScheduled(
  _env: Env,
  _event: ScheduledController,
): Promise<void> {}
