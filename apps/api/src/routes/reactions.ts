import { Hono } from "hono";
import type { AppEnv } from "../types.ts";
import { notImplemented } from "./not-implemented.ts";

export const reactionsRoutes = new Hono<AppEnv>();

reactionsRoutes.all("/reactions", () => notImplemented("Reactions"));

export async function reactionsScheduled(
  _env: Env,
  _event: ScheduledController,
): Promise<void> {}
