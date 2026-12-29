import { Hono } from "hono";
import type { AppEnv } from "../types.ts";

export const adminRoutes = new Hono<AppEnv>();

/** Auth probe. Feature admin routes live next to their feature routers. */
adminRoutes.get("/admin/session", (c) => {
  return c.json({ ok: true, email: c.get("accessEmail") ?? null });
});
