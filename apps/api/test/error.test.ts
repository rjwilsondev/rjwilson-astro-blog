import { apiErrorSchema } from "@rjwilson/shared";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { ApiError, errorHandler } from "../src/lib/errors.ts";
import type { AppEnv } from "../src/types.ts";
import { testEnv } from "./env.ts";

describe("error envelope", () => {
  it("renders ApiError as the shared JSON shape", async () => {
    const app = new Hono<AppEnv>();
    app.get("/boom", () => {
      throw new ApiError(429, "rate_limited", "Too many requests.");
    });
    app.onError(errorHandler);
    const response = await app.request("/boom");
    expect(response.status).toBe(429);
    expect(apiErrorSchema.parse(await response.json())).toEqual({
      error: { code: "rate_limited", message: "Too many requests." },
    });
  });

  it("hides unexpected errors behind a generic message", async () => {
    const app = new Hono<AppEnv>();
    app.get("/boom", () => {
      throw new Error("database password leaked");
    });
    app.onError(errorHandler);
    const response = await app.request("/boom");
    expect(response.status).toBe(500);
    const body = apiErrorSchema.parse(await response.json());
    expect(body.error.code).toBe("internal_error");
    expect(body.error.message).not.toContain("password");
  });

  it("rejects a body over 16 KB and keeps CORS headers", async () => {
    const app = createApp();
    const response = await app.request(
      "/api/v1/contact",
      {
        method: "POST",
        headers: {
          Origin: "https://rjwilson.dev",
          "Content-Type": "application/json",
          "Content-Length": String(17 * 1024),
        },
        body: JSON.stringify({ message: "x".repeat(17 * 1024) }),
      },
      testEnv(),
    );
    expect(response.status).toBe(413);
    expect(apiErrorSchema.parse(await response.json()).error.code).toBe(
      "payload_too_large",
    );
    expect(response.headers.get("access-control-allow-origin")).toBe(
      "https://rjwilson.dev",
    );
  });
});
