import { Hono } from "hono";
import type { AppEnv } from "../types.ts";
import { adminRoutes } from "./admin.ts";
import { commentsRoutes } from "./comments.ts";
import { contactRoutes } from "./contact.ts";
import { healthRoutes } from "./health.ts";
import { reactionsRoutes } from "./reactions.ts";
import { viewsRoutes } from "./views.ts";

export function mountApiRoutes(app: Hono<AppEnv>): void {
  app.route("/api/v1", healthRoutes);
  app.route("/api/v1", commentsRoutes);
  app.route("/api/v1", contactRoutes);
  app.route("/api/v1", reactionsRoutes);
  app.route("/api/v1", viewsRoutes);
  app.route("/api/v1", adminRoutes);
}
