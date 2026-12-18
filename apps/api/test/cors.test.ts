import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { testEnv } from "./env.ts";

const app = createApp();

describe("CORS", () => {
  it("allows the production site origin", async () => {
    const response = await app.request(
      "/api/v1/health",
      { headers: { Origin: "https://rjwilson.dev" } },
      testEnv(),
    );
    expect(response.headers.get("access-control-allow-origin")).toBe(
      "https://rjwilson.dev",
    );
    expect(response.headers.get("access-control-allow-credentials")).toBeNull();
  });

  it("allows the local Astro origin", async () => {
    const response = await app.request(
      "/api/v1/health",
      { headers: { Origin: "http://localhost:4321" } },
      testEnv(),
    );
    expect(response.headers.get("access-control-allow-origin")).toBe(
      "http://localhost:4321",
    );
  });

  it("does not echo an unknown origin", async () => {
    const response = await app.request(
      "/api/v1/health",
      { headers: { Origin: "https://evil.example" } },
      testEnv(),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("answers a preflight with a cacheable allow-list", async () => {
    const response = await app.request(
      "/api/v1/health",
      {
        method: "OPTIONS",
        headers: {
          Origin: "https://rjwilson.dev",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "content-type,x-visitor-id",
        },
      },
      testEnv(),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(
      "https://rjwilson.dev",
    );
    expect(response.headers.get("access-control-max-age")).toBe("86400");
    expect(
      response.headers.get("access-control-allow-headers")?.toLowerCase(),
    ).toContain("x-visitor-id");
  });
});
