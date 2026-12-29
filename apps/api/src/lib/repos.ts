import type { Context } from "hono";
import { ApiError } from "./errors.ts";
import type { Repositories } from "../ports/repositories.ts";
import type { AppEnv } from "../types.ts";

export function repositories(c: Context<AppEnv>): Repositories {
  const repos = c.get("repos");
  if (!repos) {
    throw new ApiError(
      503,
      "service_unavailable",
      "Database is not configured.",
    );
  }
  return repos;
}
