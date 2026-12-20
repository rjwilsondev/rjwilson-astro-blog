import { Hono } from "hono";
import type { AppEnv } from "../types.ts";
import { notImplemented } from "./not-implemented.ts";

export const contactRoutes = new Hono<AppEnv>();

contactRoutes.all("/contact", () => notImplemented("Contact"));
contactRoutes.all("/admin/contact", () => notImplemented("Contact"));
contactRoutes.all("/admin/contact/:id", () => notImplemented("Contact"));

export async function contactScheduled(
  _env: Env,
  _event: ScheduledController,
): Promise<void> {}
