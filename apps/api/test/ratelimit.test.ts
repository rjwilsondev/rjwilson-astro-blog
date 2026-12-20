import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { errorHandler } from "../src/lib/errors.ts";
import {
  consumeRateLimit,
  rateLimit,
  type RateLimitBinding,
} from "../src/middleware/ratelimit.ts";
import type { AppEnv } from "../src/types.ts";
import { testEnv } from "./env.ts";

describe("consumeRateLimit", () => {
  it("allows the request when the binding is absent", async () => {
    await expect(
      consumeRateLimit(undefined, "RL_WRITE:203.0.113.4"),
    ).resolves.toEqual({
      allowed: true,
      enforced: false,
    });
  });

  it("follows the binding decision", async () => {
    const binding: RateLimitBinding = {
      limit: vi.fn(async () => ({ success: false })),
    };
    await expect(consumeRateLimit(binding, "ip")).resolves.toEqual({
      allowed: false,
      enforced: true,
    });
    expect(binding.limit).toHaveBeenCalledWith({ key: "ip" });
  });
});

describe("rateLimit middleware", () => {
  function appWith(binding: RateLimitBinding | undefined) {
    const app = new Hono<AppEnv>();
    app.use("/write", rateLimit("RL_WRITE"));
    app.post("/write", (c) => c.json({ ok: true }));
    app.onError(errorHandler);
    return app.request(
      "/write",
      { method: "POST", headers: { "CF-Connecting-IP": "203.0.113.9" } },
      testEnv({ RL_WRITE: binding as Env["RL_WRITE"] }),
    );
  }

  it("returns 429 when the limiter rejects the address", async () => {
    const response = await appWith({
      limit: async () => ({ success: false }),
    });
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      error: { code: "rate_limited", message: "Too many requests." },
    });
  });

  it("continues when no limiter is bound", async () => {
    const response = await appWith(undefined);
    expect(response.status).toBe(200);
  });
});
