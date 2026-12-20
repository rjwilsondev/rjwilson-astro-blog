import { exportJWK, generateKeyPair, SignJWT } from "jose";
import type { CryptoKey } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { createMemoryRepositories } from "../src/adapters/create-repositories.ts";
import { createApp } from "../src/app.ts";
import { errorHandler } from "../src/lib/errors.ts";
import { PUBLIC_CACHE_CONTROL } from "../src/lib/http.ts";
import {
  clearAccessJwksCache,
  requireAccess,
} from "../src/middleware/access.ts";
import type { Repositories } from "../src/ports/repositories.ts";
import { commentsRoutes, commentsScheduled } from "../src/routes/comments.ts";
import type { AppEnv } from "../src/types.ts";
import { testEnv } from "./env.ts";
import { createCommentsD1 } from "./sqlite-d1.ts";

const team = "team.cloudflareaccess.com";
const aud = "aud-tag";

function appFor(repos: Repositories): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("repos", repos);
    await next();
  });
  app.use("/api/v1/admin/*", requireAccess());
  app.route("/api/v1", commentsRoutes);
  app.onError(errorHandler);
  return app;
}

async function accessToken(): Promise<string> {
  const generated = await generateKeyPair("RS256", { extractable: true });
  const jwk = await exportJWK(generated.publicKey);
  jwk.kid = "test-key";
  jwk.alg = "RS256";
  jwk.use = "sig";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/cdn-cgi/access/certs")) {
        return jsonResponse({ keys: [jwk] });
      }
      return siteverify(init);
    }),
  );
  return sign(generated.privateKey);
}

async function sign(privateKey: CryptoKey): Promise<string> {
  return new SignJWT({ email: "ryan@rjwilson.dev" })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer(`https://${team}`)
    .setAudience(aud)
    .setSubject("user-1")
    .setIssuedAt()
    .setExpirationTime("2h")
    .sign(privateKey);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function siteverify(init?: RequestInit): Response {
  const params = new URLSearchParams(String(init?.body ?? ""));
  const success = params.get("response") === "token";
  return jsonResponse({ success });
}

function postComment(
  app: Hono<AppEnv>,
  body: Record<string, unknown>,
  slug = "welcome-to-my-blog",
) {
  return app.request(
    `/api/v1/posts/${slug}/comments`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": "203.0.113.8",
        "x-visitor-id": "11111111-1111-4111-8111-111111111111",
      },
      body: JSON.stringify({ turnstileToken: "token", ...body }),
    },
    testEnv(),
  );
}

describe("comment routes", () => {
  afterEach(() => {
    clearAccessJwksCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("lists only approved comments and caches the public GET", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ success: true })),
    );
    const repos = createMemoryRepositories();
    const app = appFor(repos);
    const created = await postComment(app, {
      authorName: "Ada",
      authorEmail: "ada@example.com",
      body: "Hello **there**",
    });
    expect(created.status).toBe(201);
    const pending = (await created.json()) as Record<string, unknown>;
    expect(pending.status).toBe("pending");
    expect(pending.bodyHtml).toBe("<p>Hello <strong>there</strong></p>");
    expect(pending).not.toHaveProperty("authorEmail");
    expect(pending).not.toHaveProperty("authorHash");
    expect(created.headers.get("cache-control")).toBe("no-store");

    const empty = await app.request(
      "/api/v1/posts/welcome-to-my-blog/comments",
      {},
      testEnv(),
    );
    expect(empty.status).toBe(200);
    expect(empty.headers.get("cache-control")).toBe(PUBLIC_CACHE_CONTROL);
    expect(await empty.json()).toEqual({ items: [], nextCursor: null });

    const token = await accessToken();
    const queue = await app.request(
      "/api/v1/admin/comments?status=pending",
      { headers: { "cf-access-jwt-assertion": token } },
      testEnv(),
    );
    expect(queue.status).toBe(200);
    const queued = (await queue.json()) as {
      items: { id: string; authorEmail: string; flags: string | null }[];
    };
    expect(queued.items).toHaveLength(1);
    expect(queued.items[0]?.authorEmail).toBe("ada@example.com");
    expect(queue.headers.get("cache-control")).toBe("no-store");

    const approved = await app.request(
      `/api/v1/admin/comments/${queued.items[0]?.id}`,
      {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          "cf-access-jwt-assertion": token,
        },
        body: JSON.stringify({ status: "approved" }),
      },
      testEnv(),
    );
    expect(approved.status).toBe(200);

    const listed = await app.request(
      "/api/v1/posts/welcome-to-my-blog/comments",
      {},
      testEnv(),
    );
    const page = (await listed.json()) as { items: Record<string, unknown>[] };
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).not.toHaveProperty("authorEmail");
    expect(JSON.stringify(page)).not.toContain("ada@example.com");
  });

  it("requires an Access JWT for moderation and supports reject and delete", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes("siteverify"))
          return jsonResponse({ success: true });
        return jsonResponse({ keys: [] }, 500);
      }),
    );
    const app = appFor(createMemoryRepositories());
    const created = await postComment(app, {
      authorName: "Ada",
      body: "Please review",
    });
    const comment = (await created.json()) as { id: string };

    const missing = await app.request("/api/v1/admin/comments", {}, testEnv());
    expect(missing.status).toBe(401);
    expect(await missing.json()).toMatchObject({
      error: { code: "unauthorized" },
    });

    const token = await accessToken();
    const rejected = await app.request(
      `/api/v1/admin/comments/${comment.id}`,
      {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          "cf-access-jwt-assertion": token,
        },
        body: JSON.stringify({ status: "hidden" }),
      },
      testEnv(),
    );
    expect(rejected.status).toBe(200);
    expect(await rejected.json()).toEqual({ id: comment.id, status: "hidden" });

    const hidden = await app.request(
      "/api/v1/posts/welcome-to-my-blog/comments",
      {},
      testEnv(),
    );
    expect(await hidden.json()).toMatchObject({ items: [] });

    const removed = await app.request(
      `/api/v1/admin/comments/${comment.id}`,
      {
        method: "DELETE",
        headers: { "cf-access-jwt-assertion": token },
      },
      testEnv(),
    );
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ id: comment.id, deleted: true });
    const again = await app.request(
      `/api/v1/admin/comments/${comment.id}`,
      {
        method: "DELETE",
        headers: { "cf-access-jwt-assertion": token },
      },
      testEnv(),
    );
    expect(again.status).toBe(404);
  });

  it("blocks profanity and unsafe markup, flags mild language, and limits links", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ success: true })),
    );
    const app = appFor(createMemoryRepositories());
    const blocked = await postComment(app, {
      authorName: "Ada",
      body: "what the f.u.c.k",
    });
    expect(blocked.status).toBe(400);
    expect(await blocked.json()).toMatchObject({
      error: { code: "bad_request" },
    });

    const flagged = await postComment(app, {
      authorName: "Ada",
      body: "what the hell",
    });
    expect(flagged.status).toBe(201);
    const flaggedBody = (await flagged.json()) as { id: string };
    const token = await accessToken();
    const queue = await app.request(
      "/api/v1/admin/comments?status=pending",
      { headers: { "cf-access-jwt-assertion": token } },
      testEnv(),
    );
    const queued = (await queue.json()) as {
      items: { id: string; flags: string }[];
    };
    expect(queued.items.find((item) => item.id === flaggedBody.id)?.flags).toBe(
      "hell",
    );

    const hostile = await postComment(app, {
      authorName: "Ada",
      body: '<script>alert(1)</script><img src=x onerror="alert(1)"> [click](javascript:alert(1))',
    });
    expect(hostile.status).toBe(201);
    const stored = (await hostile.json()) as { bodyHtml: string };
    expect(stored.bodyHtml).not.toContain("<script");
    expect(stored.bodyHtml).not.toContain("<img");
    expect(stored.bodyHtml).not.toContain("javascript:");

    const links = await postComment(app, {
      authorName: "Ada",
      body: "[one](https://a.test) [two](https://b.test) https://c.test",
    });
    expect(links.status).toBe(400);
  });

  it("checks Turnstile and the write rate limit", async () => {
    const fetchImpl = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => siteverify(init),
    );
    vi.stubGlobal("fetch", fetchImpl);
    const app = appFor(createMemoryRepositories());
    const rejected = await postComment(app, {
      authorName: "Ada",
      body: "Hello",
      turnstileToken: "nope",
    });
    expect(rejected.status).toBe(403);
    expect(await rejected.json()).toMatchObject({
      error: { code: "turnstile_failed" },
    });

    const limited = await app.request(
      "/api/v1/posts/welcome-to-my-blog/comments",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          authorName: "Ada",
          body: "Hello",
          turnstileToken: "token",
        }),
      },
      testEnv({
        RL_WRITE: {
          limit: async () => ({ success: false }),
        },
      } as Partial<Env>),
    );
    expect(limited.status).toBe(429);
    expect(await limited.json()).toMatchObject({
      error: { code: "rate_limited" },
    });
  });

  it("allows one level of replies to an approved comment", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ success: true })),
    );
    const repos = createMemoryRepositories();
    const app = appFor(repos);
    const created = await postComment(app, { authorName: "Ada", body: "Root" });
    const root = (await created.json()) as { id: string };
    await repos.comments.setStatus(root.id, "approved");
    const reply = await postComment(app, {
      authorName: "Grace",
      body: "Reply",
      parentId: root.id,
    });
    expect(reply.status).toBe(201);
    const child = (await reply.json()) as { id: string; parentId: string };
    expect(child.parentId).toBe(root.id);
    await repos.comments.setStatus(child.id, "approved");
    const nested = await postComment(app, {
      authorName: "Lin",
      body: "Too deep",
      parentId: child.id,
    });
    expect(nested.status).toBe(400);
    const missing = await postComment(app, {
      authorName: "Lin",
      body: "Where",
      parentId: "missing-comment",
    });
    expect(missing.status).toBe(400);
  });

  it("rejects a bad slug, a honeypot, and admin calls on the real app without a database", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ success: true })),
    );
    const app = appFor(createMemoryRepositories());
    const slug = await app.request(
      "/api/v1/posts/Not_A_Slug/comments",
      {},
      testEnv(),
    );
    expect(slug.status).toBe(400);
    const honeypot = await postComment(app, {
      authorName: "Ada",
      body: "Hello",
      honeypot: "filled",
    });
    expect(honeypot.status).toBe(400);
    expect(await honeypot.json()).toMatchObject({
      error: { code: "validation_error" },
    });

    const real = createApp();
    const listed = await real.request(
      "/api/v1/posts/welcome-to-my-blog/comments",
      {},
      testEnv(),
    );
    expect(listed.status).toBe(503);
    const admin = await real.request("/api/v1/admin/comments", {}, testEnv());
    expect(admin.status).toBe(401);
  });

  it("purges old spam from the scheduled job", async () => {
    const db = createCommentsD1();
    await db
      .prepare(
        "INSERT INTO comments (id, post_slug, parent_id, author_name, author_email, author_hash, body_md, body_html, status, flags, created_at, updated_at) VALUES (?, ?, NULL, 'Ada', NULL, NULL, 'spam', '<p>spam</p>', 'spam', NULL, ?, NULL)",
      )
      .bind("old-spam", "welcome-to-my-blog", "2026-01-01T00:00:00.000Z")
      .run();
    await db
      .prepare(
        "INSERT INTO comments (id, post_slug, parent_id, author_name, author_email, author_hash, body_md, body_html, status, flags, created_at, updated_at) VALUES (?, ?, NULL, 'Grace', NULL, NULL, 'keep', '<p>keep</p>', 'approved', NULL, ?, NULL)",
      )
      .bind("keep", "welcome-to-my-blog", "2026-01-01T00:00:00.000Z")
      .run();
    await commentsScheduled({ DB: db } as Env, {
      cron: "0 3 * * *",
      scheduledTime: Date.parse("2026-06-01T03:00:00.000Z"),
      noRetry() {},
    });
    const remaining = await db
      .prepare("SELECT id FROM comments ORDER BY id")
      .all<{ id: string }>();
    expect(remaining.results?.map((row) => row.id)).toEqual(["keep"]);
  });
});
