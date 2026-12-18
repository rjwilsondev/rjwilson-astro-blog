import { apiErrorSchema, healthResponseSchema } from "@rjwilson/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { testEnv } from "./env.ts";

const app = createApp();

describe("GET /api/v1/health", () => {
  it("returns the health document and does not cache it", async () => {
    const response = await app.request("/api/v1/health", {}, testEnv());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(healthResponseSchema.parse(await response.json())).toEqual({
      ok: true,
      service: "rjwilson-api",
    });
  });

  it("uses the error envelope for an unknown path", async () => {
    const response = await app.request("/api/v1/missing", {}, testEnv());
    expect(response.status).toBe(404);
    expect(apiErrorSchema.parse(await response.json())).toEqual({
      error: { code: "not_found", message: "Not found." },
    });
  });
});
