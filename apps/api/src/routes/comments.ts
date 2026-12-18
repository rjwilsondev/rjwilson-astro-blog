import { Hono } from "hono";
import type { AppEnv } from "../types.ts";
import { notImplemented } from "./not-implemented.ts";

export const commentsRoutes = new Hono<AppEnv>();

commentsRoutes.all("/posts/:slug/comments", () => notImplemented("Comments"));
commentsRoutes.all("/admin/comments", () => notImplemented("Comments"));
commentsRoutes.all("/admin/comments/:id", () => notImplemented("Comments"));

export async function commentsScheduled(
  _env: Env,
  _event: ScheduledController,
): Promise<void> {}
