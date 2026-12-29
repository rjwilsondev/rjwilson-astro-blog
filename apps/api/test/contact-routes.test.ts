import { apiErrorSchema } from "@rjwilson/shared";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryRepositories } from "../src/adapters/create-repositories.ts";
import { createApp } from "../src/app.ts";
import { errorHandler } from "../src/lib/errors.ts";
import { requireAccess } from "../src/middleware/access.ts";
import type { Repositories } from "../src/ports/repositories.ts";
import { contactRoutes } from "../src/routes/contact.ts";
import type { AppEnv } from "../src/types.ts";
import { testEnv } from "./env.ts";

const valid = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  subject: "Hello",
  message: "This message is long enough.",
  turnstileToken: "token",
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function appWith(repos: Repositories): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("repos", repos);
    await next();
  });
  app.use("/api/v1/admin/*", requireAccess());
  app.route("/api/v1", contactRoutes);
  app.onError(errorHandler);
  return app;
}

function jsonRequest(
  body: unknown,
  headers: HeadersInit = {},
  method = "POST",
): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  };
}

function installFetch(options: {
  turnstile?: { success: boolean } | "down";
  resend?: { status: number; body: unknown };
}): ReturnType<typeof vi.fn> {
  const fetchImpl = vi.fn(
    async (url: RequestInfo | URL, init?: RequestInit) => {
      const href = String(url);
      if (href.includes("siteverify")) {
        if (options.turnstile === "down") throw new Error("network");
        return new Response(
          JSON.stringify(options.turnstile ?? { success: true }),
          {
            status: 200,
          },
        );
      }
      if (href.includes("api.resend.com")) {
        const resend = options.resend ?? { status: 200, body: { id: "re_1" } };
        return new Response(JSON.stringify(resend.body), {
          status: resend.status,
        });
      }
      throw new Error(`unexpected fetch ${href} ${String(init?.method)}`);
    },
  );
  vi.stubGlobal("fetch", fetchImpl);
  return fetchImpl;
}

describe("POST /api/v1/contact", () => {
  it("rejects invalid fields and a filled honeypot before Turnstile", async () => {
    const fetchImpl = installFetch({});
    const app = createApp();
    const short = await app.request(
      "/api/v1/contact",
      jsonRequest({ ...valid, message: "short", email: "nope" }),
      testEnv(),
    );
    expect(short.status).toBe(400);
    const body = apiErrorSchema.parse(await short.json());
    expect(body.error.code).toBe("validation_error");
    expect(body.error.details?.map((detail) => detail.path).sort()).toEqual([
      "email",
      "message",
    ]);

    const honeypot = await app.request(
      "/api/v1/contact",
      jsonRequest({ ...valid, honeypot: "https://spam.example" }),
      testEnv(),
    );
    expect(honeypot.status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns 503 when the database is not configured", async () => {
    const fetchImpl = installFetch({});
    const response = await createApp().request(
      "/api/v1/contact",
      jsonRequest(valid),
      testEnv(),
    );
    expect(response.status).toBe(503);
    expect(apiErrorSchema.parse(await response.json()).error.code).toBe(
      "service_unavailable",
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rate limits before storing or calling Turnstile", async () => {
    const fetchImpl = installFetch({});
    const repos = createMemoryRepositories();
    const response = await appWith(repos).request(
      "/api/v1/contact",
      jsonRequest(valid),
      testEnv({
        RL_WRITE: { limit: async () => ({ success: false }) },
      }),
    );
    expect(response.status).toBe(429);
    expect(apiErrorSchema.parse(await response.json()).error.code).toBe(
      "rate_limited",
    );
    expect(fetchImpl).not.toHaveBeenCalled();
    expect((await repos.contact.list({ limit: 10 })).items).toHaveLength(0);
  });

  it("rejects a failed Turnstile token and a missing secret", async () => {
    const repos = createMemoryRepositories();
    installFetch({ turnstile: { success: false } });
    const rejected = await appWith(repos).request(
      "/api/v1/contact",
      jsonRequest(valid),
      testEnv(),
    );
    expect(rejected.status).toBe(403);
    expect(apiErrorSchema.parse(await rejected.json()).error.code).toBe(
      "turnstile_failed",
    );

    installFetch({});
    const unavailable = await appWith(repos).request(
      "/api/v1/contact",
      jsonRequest(valid),
      testEnv({ TURNSTILE_SECRET_KEY: "" }),
    );
    expect(unavailable.status).toBe(500);
    expect(apiErrorSchema.parse(await unavailable.json()).error.code).toBe(
      "internal_error",
    );
    expect((await repos.contact.list({ limit: 10 })).items).toHaveLength(0);
  });

  it("stores the submission and sends one plain-text email to Ryan", async () => {
    const fetchImpl = installFetch({
      resend: { status: 200, body: { id: "re_1" } },
    });
    const repos = createMemoryRepositories();
    const response = await appWith(repos).request(
      "/api/v1/contact",
      jsonRequest({
        ...valid,
        name: "Ada\u0007 Lovelace",
        message: "Hello <b>there</b>, this is long enough.",
      }),
      testEnv(),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { ok: boolean; id: string };
    expect(body.ok).toBe(true);

    const stored = (await repos.contact.list({ limit: 10 })).items[0];
    expect(stored?.id).toBe(body.id);
    expect(stored?.name).toBe("Ada Lovelace");
    expect(stored?.emailStatus).toBe("sent");
    expect(stored?.emailError).toBeNull();
    expect(stored?.visitorHash).toMatch(/^[0-9a-f]{32}$/);

    const resendCall = fetchImpl.mock.calls.find((call) =>
      String(call[0]).includes("api.resend.com"),
    );
    const payload = JSON.parse(String(resendCall?.[1]?.body)) as Record<
      string,
      unknown
    >;
    expect(payload.from).toBe("forms@rjwilson.dev");
    expect(payload.to).toEqual(["ryan@rjwilson.dev"]);
    expect(payload.reply_to).toBe("ada@example.com");
    expect(payload.text).toContain("Hello <b>there</b>, this is long enough.");
    expect(payload).not.toHaveProperty("html");
    expect(
      fetchImpl.mock.calls.filter((call) =>
        String(call[0]).includes("api.resend.com"),
      ),
    ).toHaveLength(1);
  });

  it("returns thanks when Resend fails or hits the daily quota", async () => {
    const repos = createMemoryRepositories();
    installFetch({
      resend: {
        status: 429,
        body: { name: "daily_quota_exceeded", message: "over quota" },
      },
    });
    const quota = await appWith(repos).request(
      "/api/v1/contact",
      jsonRequest(valid),
      testEnv(),
    );
    expect(quota.status).toBe(200);
    const first = (await repos.contact.list({ limit: 10 })).items[0];
    expect(first?.emailStatus).toBe("failed");
    expect(first?.emailError).toBe("quota:daily_quota_exceeded");

    installFetch({
      resend: { status: 500, body: { name: "internal_server_error" } },
    });
    const failed = await appWith(repos).request(
      "/api/v1/contact",
      jsonRequest({ ...valid, email: "grace@example.com" }),
      testEnv(),
    );
    expect(failed.status).toBe(200);
    const second = (await repos.contact.list({ limit: 10 })).items.find(
      (item) => item.email === "grace@example.com",
    );
    expect(second?.emailStatus).toBe("failed");
    expect(second?.emailError).toBe("retry:500:internal_server_error");
  });
});

describe("admin contact routes", () => {
  it("requires Access on the real app", async () => {
    const response = await createApp().request(
      "/api/v1/admin/contact",
      {},
      testEnv(),
    );
    expect(response.status).toBe(401);
    expect(apiErrorSchema.parse(await response.json()).error.code).toBe(
      "unauthorized",
    );
  });

  it("lists submissions and updates status for a bypassed admin", async () => {
    const repos = createMemoryRepositories();
    const created = await repos.contact.insert({
      name: "Ada",
      email: "ada@example.com",
      message: "This message is long enough.",
    });
    const env = testEnv({
      ENVIRONMENT: "development",
      ACCESS_DEV_BYPASS: "true",
    });
    const app = appWith(repos);
    const list = await app.request("/api/v1/admin/contact?limit=10", {}, env);
    expect(list.status).toBe(200);
    expect(list.headers.get("cache-control")).toBe("no-store");
    const page = (await list.json()) as { items: { id: string }[] };
    expect(page.items.map((item) => item.id)).toEqual([created.id]);

    const patched = await app.request(
      `/api/v1/admin/contact/${created.id}`,
      jsonRequest({ status: "archived" }, {}, "PATCH"),
      env,
    );
    expect(patched.status).toBe(200);
    expect(await patched.json()).toEqual({
      ok: true,
      id: created.id,
      status: "archived",
    });

    const missing = await app.request(
      "/api/v1/admin/contact/missing",
      jsonRequest({ status: "read" }, {}, "PATCH"),
      env,
    );
    expect(missing.status).toBe(404);

    const invalid = await app.request(
      `/api/v1/admin/contact/${created.id}`,
      jsonRequest({ status: "deleted" }, {}, "PATCH"),
      env,
    );
    expect(invalid.status).toBe(400);
    expect(apiErrorSchema.parse(await invalid.json()).error.code).toBe(
      "validation_error",
    );
  });
});
