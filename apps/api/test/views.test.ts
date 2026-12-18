import { PUBLIC_CACHE_CONTROL } from "../src/lib/http.ts";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { viewsScheduled } from "../src/routes/views.ts";
import { D1ViewCounterRepository } from "../src/adapters/d1/view-repository.ts";
import { testEnv } from "./env.ts";
import { SqliteD1 } from "./sqlite-d1.ts";

const app = createApp();
const slug = "welcome-to-my-blog";
const visitorA = "6b9c1c3e-8f2a-4d5b-9c1e-2a4b6d8f0e12";
const visitorB = "7c0d2d4f-9a3b-4e6c-8d2f-3b5c7e9a1f23";
const browser =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function envFor(database: SqliteD1, overrides: Partial<Env> = {}): Env {
  return testEnv({ DB: database.asBinding(), ...overrides });
}

function postView(
  database: SqliteD1,
  headers: HeadersInit = {},
  path = `/api/v1/views/${slug}`,
  overrides: Partial<Env> = {},
) {
  return app.request(
    path,
    {
      method: "POST",
      headers: {
        "user-agent": browser,
        "x-visitor-id": visitorA,
        ...headers,
      },
    },
    envFor(database, overrides),
  );
}

describe("view routes", () => {
  it("records a view once per visitor per day and does not cache the write", async () => {
    const database = new SqliteD1();
    const first = await postView(database);
    const second = await postView(database);
    const other = await postView(database, { "x-visitor-id": visitorB });
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("no-store");
    expect(await first.json()).toEqual({
      postSlug: slug,
      total: 1,
      uniqueTotal: 1,
    });
    expect(await second.json()).toEqual({
      postSlug: slug,
      total: 2,
      uniqueTotal: 1,
    });
    expect(await other.json()).toEqual({
      postSlug: slug,
      total: 3,
      uniqueTotal: 2,
    });
    expect(database.tableCount("post_view_uniques_daily")).toBe(2);
  });

  it("serves a public cached count without recording", async () => {
    const database = new SqliteD1();
    await postView(database);
    const response = await app.request(
      `/api/v1/views/${slug}`,
      { headers: { "user-agent": browser, "x-visitor-id": visitorB } },
      envFor(database),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe(PUBLIC_CACHE_CONTROL);
    expect(await response.json()).toEqual({
      postSlug: slug,
      total: 1,
      uniqueTotal: 1,
    });
    expect(database.tableCount("post_views")).toBe(1);

    const batch = await app.request(
      `/api/v1/views?slugs=${slug},${slug}`,
      {},
      envFor(database),
    );
    expect(batch.headers.get("cache-control")).toBe(PUBLIC_CACHE_CONTROL);
    expect(await batch.json()).toEqual([
      { postSlug: slug, total: 1, uniqueTotal: 1 },
    ]);
  });

  it("returns an empty batch and a zero count for a known post", async () => {
    const database = new SqliteD1();
    const empty = await app.request("/api/v1/views", {}, envFor(database));
    expect(empty.status).toBe(200);
    expect(empty.headers.get("cache-control")).toBe(PUBLIC_CACHE_CONTROL);
    expect(await empty.json()).toEqual([]);
    const missing = await app.request(
      `/api/v1/views/${slug}`,
      {},
      envFor(database),
    );
    expect(await missing.json()).toEqual({
      postSlug: slug,
      total: 0,
      uniqueTotal: 0,
    });
    expect(database.tableCount("post_views")).toBe(0);
  });

  it("returns 503 when view recording is disabled and still serves the count", async () => {
    const database = new SqliteD1();
    const denied = await postView(database, {}, `/api/v1/views/${slug}`, {
      VIEWS_ENABLED: "false",
    });
    expect(denied.status).toBe(503);
    expect(await denied.json()).toEqual({
      error: {
        code: "service_unavailable",
        message: "Page view recording is disabled.",
      },
    });
    const stillOff = await app.request(
      "/api/v1/views/NOT_A_SLUG",
      { method: "POST" },
      envFor(database, { VIEWS_ENABLED: "false" }),
    );
    expect(stillOff.status).toBe(503);
    const read = await app.request(
      `/api/v1/views/${slug}`,
      {},
      envFor(database, { VIEWS_ENABLED: "false" }),
    );
    expect(read.status).toBe(200);
    expect(read.headers.get("cache-control")).toBe(PUBLIC_CACHE_CONTROL);
    expect(database.tableCount("post_views")).toBe(0);
  });

  it("rejects a bad slug and does not create a row for an unknown one", async () => {
    const database = new SqliteD1();
    const invalid = await postView(database, {}, "/api/v1/views/Not_A_Slug");
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({
      error: {
        code: "validation_error",
        message: "Request validation failed.",
        details: [{ path: "slug", message: "Enter a lowercase post slug." }],
      },
    });
    const unknown = await postView(database, {}, "/api/v1/views/not-a-post");
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual({
      error: { code: "not_found", message: "Post not found." },
    });
    const tooMany = await app.request(
      `/api/v1/views?slugs=${Array.from({ length: 41 }, () => slug).join(",")}`,
      {},
      envFor(database),
    );
    expect(tooMany.status).toBe(400);
    expect(database.tableCount("post_views")).toBe(0);
  });

  it("does not count bots or prefetched requests", async () => {
    const database = new SqliteD1();
    const bot = await postView(database, {
      "user-agent": "Mozilla/5.0 Googlebot/2.1",
    });
    const prefetch = await postView(database, { purpose: "prefetch" });
    const prerender = await postView(database, { "sec-purpose": "prerender" });
    expect(bot.status).toBe(200);
    expect(await bot.json()).toEqual({
      postSlug: slug,
      total: 0,
      uniqueTotal: 0,
    });
    expect(prefetch.status).toBe(200);
    expect(prerender.status).toBe(200);
    expect(database.tableCount("post_views")).toBe(0);
    expect(bot.headers.get("cache-control")).toBe("no-store");
  });

  it("falls back to a daily visitor hash when the id is missing", async () => {
    const database = new SqliteD1();
    const headers = {
      "x-visitor-id": "",
      "user-agent": browser,
      "cf-connecting-ip": "203.0.113.8",
    };
    const first = await postView(database, headers);
    const second = await postView(database, headers);
    expect(await first.json()).toMatchObject({ total: 1, uniqueTotal: 1 });
    expect(await second.json()).toMatchObject({ total: 2, uniqueTotal: 1 });
  });
});

describe("views scheduled cleanup", () => {
  it("does nothing when the database binding is missing", async () => {
    await expect(
      viewsScheduled(testEnv(), {
        cron: "0 3 * * *",
        scheduledTime: Date.UTC(2026, 11, 18, 3, 0, 0),
        noRetry() {},
      }),
    ).resolves.toBeUndefined();
  });

  it("prunes dedupe rows before the scheduled UTC day and keeps totals", async () => {
    const database = new SqliteD1();
    const repo = new D1ViewCounterRepository(database.asBinding());
    await repo.record({
      postSlug: slug,
      visitorHash: "visitor-a",
      utcDate: "2026-12-17",
    });
    await repo.record({
      postSlug: slug,
      visitorHash: "visitor-a",
      utcDate: "2026-12-18",
    });
    const before = await repo.get(slug);
    await viewsScheduled(envFor(database), {
      cron: "0 3 * * *",
      scheduledTime: Date.UTC(2026, 11, 18, 3, 0, 0),
      noRetry() {},
    });
    expect(await repo.get(slug)).toEqual(before);
    expect(database.tableCount("post_view_uniques_daily")).toBe(1);
    const recounted = await repo.record({
      postSlug: slug,
      visitorHash: "visitor-a",
      utcDate: "2026-12-17",
    });
    expect(recounted).toEqual({
      postSlug: slug,
      total: 3,
      uniqueTotal: 3,
    });
    const sameDay = await repo.record({
      postSlug: slug,
      visitorHash: "visitor-a",
      utcDate: "2026-12-18",
    });
    expect(sameDay.uniqueTotal).toBe(3);
    expect(sameDay.total).toBe(4);
  });
});
