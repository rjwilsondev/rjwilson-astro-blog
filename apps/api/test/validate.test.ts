import { contactSubmissionSchema } from "@rjwilson/shared";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { errorHandler } from "../src/lib/errors.ts";
import { jsonBody } from "../src/middleware/validate.ts";
import type { AppEnv } from "../src/types.ts";

function validationApp() {
  const app = new Hono<AppEnv>();
  app.post("/api/v1/contact", jsonBody(contactSubmissionSchema), (c) => {
    return c.json({ name: c.req.valid("json").name });
  });
  app.onError(errorHandler);
  return app;
}

const valid = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  message: "This message is long enough.",
  turnstileToken: "token",
};

describe("Zod validation", () => {
  it("accepts a valid contact body", async () => {
    const response = await validationApp().request("/api/v1/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(valid),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: "Ada Lovelace" });
  });

  it("returns the error envelope with field details", async () => {
    const response = await validationApp().request("/api/v1/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...valid, email: "nope", message: "short" }),
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      error: {
        code: string;
        message: string;
        details: { path: string; message: string }[];
      };
    };
    expect(body.error.code).toBe("validation_error");
    expect(body.error.message).toBe("Request validation failed.");
    expect(body.error.details.map((detail) => detail.path).sort()).toEqual([
      "email",
      "message",
    ]);
  });

  it("rejects a body that is not JSON", async () => {
    const response = await validationApp().request("/api/v1/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    });
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("validation_error");
  });
});
