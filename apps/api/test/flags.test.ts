import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { isViewsEnabled } from "../src/lib/flags.ts";
import { testEnv } from "./env.ts";

describe("VIEWS_ENABLED", () => {
  it("is on only for the exact string true", () => {
    expect(isViewsEnabled("true")).toBe(true);
    expect(isViewsEnabled("false")).toBe(false);
    expect(isViewsEnabled(undefined)).toBe(false);
  });

  it("refuses a view write when the kill switch is off", async () => {
    const response = await createApp().request(
      "/api/v1/views/welcome-to-my-blog",
      { method: "POST" },
      testEnv({ VIEWS_ENABLED: "false" }),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: {
        code: "service_unavailable",
        message: "Page view recording is disabled.",
      },
    });
  });
});
