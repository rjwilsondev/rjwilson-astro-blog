import { VISITOR_ID_HEADER } from "@rjwilson/shared";
import { describe, expect, it } from "vitest";
import { D1ReactionRepository } from "../src/adapters/d1/reaction-repository.ts";
import { MemoryReactionRepository } from "../src/adapters/memory/reaction-repository.ts";
import type { ReactionRepository } from "../src/ports/repositories.ts";
import { createApp } from "../src/app.ts";
import { createMemoryD1, type MemoryD1Database } from "./memory-d1.ts";
import { testEnv } from "./env.ts";

const visitorA = "6b9c1c3e-8f2a-4d5b-9c1e-2a4b6d8f0e12";
const visitorB = "7c0d2d4f-9a3b-4e6c-8d2f-3b5c7e9a1f23";

describe("reaction repository", () => {
  it("toggles on and off without inflating the rollup", async () => {
    await expectToggleCycle(new MemoryReactionRepository());
  });

  it("keeps the D1 rollup equal to the reaction rows", async () => {
    const db = createMemoryD1();
    const repo = new D1ReactionRepository(db);
    expect(db.batchCalls).toBe(0);
    await expectToggleCycle(repo);
    expect(db.batchCalls).toBe(7);
    expect(rollupRows(db)).toEqual(recountRows(db));
  });

  it("uses one batch and rolls it back when a later statement fails", async () => {
    const db = createMemoryD1();
    const before = recountRows(db);
    await expect(
      db.batch([
        db
          .prepare(
            `INSERT INTO reactions (
              target_type, target_id, kind, visitor_hash, created_at
            ) VALUES (?, ?, ?, ?, ?)`,
          )
          .bind("post", "welcome-to-my-blog", "like", "hash", "2026-12-18"),
        db.prepare("INSERT INTO missing_table (id) VALUES (?)").bind("x"),
      ]),
    ).rejects.toThrow();
    expect(db.batchCalls).toBe(1);
    expect(recountRows(db)).toEqual(before);
  });
});

describe("reactions routes", () => {
  const app = createApp();

  it("rejects a kind outside the allowlist", async () => {
    const response = await app.request(
      "/api/v1/reactions",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          targetType: "post",
          targetId: "welcome-to-my-blog",
          kind: "upvote",
        }),
      },
      testEnv(),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as {
      error: { details?: { path: string }[] };
    };
    expect(body).toMatchObject({
      error: {
        code: "validation_error",
        message: "Request validation failed.",
      },
    });
    expect(body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "kind" })]),
    );
  });

  it("rejects a post id that is not a slug and accepts a comment id", async () => {
    const slug = await app.request(
      "/api/v1/reactions",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          [VISITOR_ID_HEADER]: visitorA,
        },
        body: JSON.stringify({
          targetType: "post",
          targetId: "Not A Slug",
          kind: "like",
        }),
      },
      testEnv(withDb()),
    );
    expect(slug.status).toBe(400);
    const slugBody = (await slug.json()) as {
      error: { details?: { path: string }[] };
    };
    expect(slugBody.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: "targetId" })]),
    );

    const comment = await app.request(
      "/api/v1/reactions?target_type=comment&target_id=Comment_1",
      { headers: { [VISITOR_ID_HEADER]: visitorA } },
      testEnv(withDb()),
    );
    expect(comment.status).toBe(200);
    expect(await comment.json()).toMatchObject({
      targetType: "comment",
      targetId: "Comment_1",
      active: [],
    });
  });

  it("returns 429 when the write limiter rejects the address", async () => {
    const response = await app.request(
      "/api/v1/reactions",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "CF-Connecting-IP": "203.0.113.9",
          [VISITOR_ID_HEADER]: visitorA,
        },
        body: JSON.stringify({
          targetType: "post",
          targetId: "welcome-to-my-blog",
          kind: "like",
        }),
      },
      testEnv({
        ...withDb(),
        RL_WRITE: {
          limit: async () => ({ success: false }),
        } as Env["RL_WRITE"],
      }),
    );
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      error: { code: "rate_limited", message: "Too many requests." },
    });
  });

  it("returns counts and the visitor's active kinds, and does not cache them", async () => {
    const env = testEnv(withDb());
    const first = await postReaction(app, env, visitorA, "like");
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("no-store");
    expect(await first.json()).toEqual({
      targetType: "post",
      targetId: "welcome-to-my-blog",
      counts: [
        { kind: "like", count: 1 },
        { kind: "love", count: 0 },
        { kind: "celebrate", count: 0 },
        { kind: "insight", count: 0 },
      ],
      active: ["like"],
    });

    const other = await getReactions(app, env, visitorB);
    expect(await other.json()).toMatchObject({
      active: [],
      counts: expect.arrayContaining([{ kind: "like", count: 1 }]),
    });

    const off = await postReaction(app, env, visitorA, "like");
    expect(await off.json()).toMatchObject({
      active: [],
      counts: [
        { kind: "like", count: 0 },
        { kind: "love", count: 0 },
        { kind: "celebrate", count: 0 },
        { kind: "insight", count: 0 },
      ],
    });
  });

  it("answers 503 when the database is not configured", async () => {
    const response = await getReactions(app, testEnv(), visitorA);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: {
        code: "service_unavailable",
        message: "Database is not configured.",
      },
    });
  });

  it("fails closed when the visitor hash secret is missing", async () => {
    const response = await getReactions(
      app,
      testEnv({ ...withDb(), VISITOR_HASH_SECRET: undefined }),
      visitorA,
    );
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: {
        code: "internal_error",
        message: "Visitor hashing is not configured.",
      },
    });
  });
});

async function expectToggleCycle(repo: ReactionRepository): Promise<void> {
  const target = {
    targetType: "post" as const,
    targetId: "welcome-to-my-blog",
  };
  const on = await repo.toggle({
    ...target,
    kind: "like",
    visitorHash: "visitor-a",
  });
  expect(on.active).toBe(true);
  expect(on.counts).toEqual([{ kind: "like", count: 1 }]);

  const again = await repo.toggle({
    ...target,
    kind: "like",
    visitorHash: "visitor-a",
  });
  expect(again.active).toBe(false);
  expect(again.counts).toEqual([]);

  const restored = await repo.toggle({
    ...target,
    kind: "like",
    visitorHash: "visitor-a",
  });
  expect(restored.counts).toEqual([{ kind: "like", count: 1 }]);

  const secondVisitor = await repo.toggle({
    ...target,
    kind: "like",
    visitorHash: "visitor-b",
  });
  expect(secondVisitor.counts).toEqual([{ kind: "like", count: 2 }]);

  const love = await repo.toggle({
    ...target,
    kind: "love",
    visitorHash: "visitor-a",
  });
  expect(love.counts).toEqual([
    { kind: "like", count: 2 },
    { kind: "love", count: 1 },
  ]);

  const comment = await repo.toggle({
    targetType: "comment",
    targetId: "comment-1",
    kind: "insight",
    visitorHash: "visitor-a",
  });
  expect(comment.counts).toEqual([{ kind: "insight", count: 1 }]);
  expect(await repo.counts("post", "welcome-to-my-blog")).toEqual([
    { kind: "like", count: 2 },
    { kind: "love", count: 1 },
  ]);
  expect(
    await repo.kindsForVisitor("post", "welcome-to-my-blog", "visitor-a"),
  ).toEqual(["like", "love"]);
  expect(
    await repo.kindsForVisitor("post", "welcome-to-my-blog", "visitor-b"),
  ).toEqual(["like"]);

  const unlike = await repo.toggle({
    ...target,
    kind: "like",
    visitorHash: "visitor-a",
  });
  expect(unlike.active).toBe(false);
  expect(unlike.counts).toEqual([
    { kind: "like", count: 1 },
    { kind: "love", count: 1 },
  ]);
}

function withDb(): Partial<Env> {
  return { DB: createMemoryD1() };
}

function postReaction(
  app: ReturnType<typeof createApp>,
  env: Env,
  visitorId: string,
  kind: string,
) {
  return app.request(
    "/api/v1/reactions",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [VISITOR_ID_HEADER]: visitorId,
      },
      body: JSON.stringify({
        targetType: "post",
        targetId: "welcome-to-my-blog",
        kind,
      }),
    },
    env,
  );
}

function getReactions(
  app: ReturnType<typeof createApp>,
  env: Env,
  visitorId: string,
) {
  return app.request(
    "/api/v1/reactions?target_type=post&target_id=welcome-to-my-blog",
    { headers: { [VISITOR_ID_HEADER]: visitorId } },
    env,
  );
}

function rollupRows(db: MemoryD1Database) {
  return db.sqlite
    .prepare(
      `SELECT target_type, target_id, kind, count
       FROM reaction_counts
       ORDER BY target_type, target_id, kind`,
    )
    .all();
}

function recountRows(db: MemoryD1Database) {
  return db.sqlite
    .prepare(
      `SELECT target_type, target_id, kind, COUNT(*) AS count
       FROM reactions
       GROUP BY target_type, target_id, kind
       ORDER BY target_type, target_id, kind`,
    )
    .all();
}
