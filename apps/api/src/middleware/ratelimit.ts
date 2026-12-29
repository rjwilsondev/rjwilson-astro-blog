import type { MiddlewareHandler } from "hono";
import { ApiError } from "../lib/errors.ts";
import type { AppEnv } from "../types.ts";

export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface RateLimitDecision {
  allowed: boolean;
  /** False when the binding is absent, which is expected in local dev and unit tests. */
  enforced: boolean;
}

export async function consumeRateLimit(
  binding: RateLimitBinding | undefined,
  key: string,
): Promise<RateLimitDecision> {
  if (!binding || typeof binding.limit !== "function") {
    return { allowed: true, enforced: false };
  }
  const { success } = await binding.limit({ key });
  return { allowed: success, enforced: true };
}

export type RateLimitName = "RL_WRITE" | "RL_ADMIN";

function clientAddress(header: (name: string) => string | undefined): string {
  return (
    header("cf-connecting-ip") ??
    header("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

export function rateLimit(name: RateLimitName): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const decision = await consumeRateLimit(
      c.env[name],
      `${name}:${clientAddress((header) => c.req.header(header))}`,
    );
    if (!decision.allowed) {
      throw new ApiError(429, "rate_limited", "Too many requests.");
    }
    await next();
  };
}
