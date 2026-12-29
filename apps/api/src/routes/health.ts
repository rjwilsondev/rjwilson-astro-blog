import { Hono } from "hono";
import { healthResponseSchema, type HealthResponse } from "@rjwilson/shared";
import { NO_STORE } from "../lib/http.ts";
import type { AppEnv } from "../types.ts";

export const healthRoutes = new Hono<AppEnv>();

healthRoutes.get("/health", (c) => {
  const body: HealthResponse = { ok: true, service: "rjwilson-api" };
  healthResponseSchema.parse(body);
  c.header("Cache-Control", NO_STORE);
  return c.json(body);
});
