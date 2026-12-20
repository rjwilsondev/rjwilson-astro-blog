import { describe, expect, it } from "vitest";
import { D1ViewCounterRepository } from "../src/adapters/d1/view-repository.ts";
import { MemoryViewCounterRepository } from "../src/adapters/memory/view-repository.ts";
import type { ViewCounterRepository } from "../src/ports/repositories.ts";
import type { RecordView, ViewCount } from "@rjwilson/shared";
import { SqliteD1 } from "./sqlite-d1.ts";

const post = "welcome-to-my-blog";

function view(total: number, uniqueTotal: number): ViewCount {
  return { postSlug: post, total, uniqueTotal };
}

function record(
  repo: ViewCounterRepository,
  utcDate: string,
  visitorHash = "visitor-a",
): Promise<ViewCount> {
  const input: RecordView = { postSlug: post, visitorHash, utcDate };
  return repo.record(input);
}

function behaves(create: () => ViewCounterRepository): void {
  it("counts every view and one unique visitor per UTC day", async () => {
    const repo = create();
    expect(await record(repo, "2026-12-18")).toEqual(view(1, 1));
    expect(await record(repo, "2026-12-18")).toEqual(view(2, 1));
    expect(await record(repo, "2026-12-18", "visitor-b")).toEqual(view(3, 2));
    expect(await record(repo, "2026-12-19")).toEqual(view(4, 3));
    expect(await repo.get(post)).toEqual(view(4, 3));
  });

  it("returns zeros for a post that has never been counted", async () => {
    const repo = create();
    expect(await repo.get("missing-post")).toEqual({
      postSlug: "missing-post",
      total: 0,
      uniqueTotal: 0,
    });
    expect(await repo.getMany([])).toEqual([]);
    expect(await repo.getMany(["missing-post", post])).toEqual([
      { postSlug: "missing-post", total: 0, uniqueTotal: 0 },
      view(0, 0),
    ]);
  });

  it("keeps post counters separate", async () => {
    const repo = create();
    await repo.record({
      postSlug: "welcome-to-my-blog",
      visitorHash: "visitor-a",
      utcDate: "2026-12-18",
    });
    await repo.record({
      postSlug: "other-post",
      visitorHash: "visitor-a",
      utcDate: "2026-12-18",
    });
    const counts = await repo.getMany(["other-post", post]);
    expect(counts).toEqual([
      { postSlug: "other-post", total: 1, uniqueTotal: 1 },
      view(1, 1),
    ]);
  });

  it("drops expired dedupe rows without changing stored totals", async () => {
    const repo = create();
    await record(repo, "2026-12-17");
    await record(repo, "2026-12-18");
    const before = await repo.get(post);
    expect(before).toEqual(view(2, 2));
    expect(await repo.purgeDailyUniquesBefore("2026-12-18")).toBe(1);
    expect(await repo.get(post)).toEqual(before);
    expect(await record(repo, "2026-12-18")).toEqual(view(3, 2));
    expect(await record(repo, "2026-12-17")).toEqual(view(4, 3));
  });
}

describe("memory view counter", () => {
  behaves(() => new MemoryViewCounterRepository());
});

describe("D1 view counter", () => {
  behaves(() => new D1ViewCounterRepository(new SqliteD1().asBinding()));

  it("reads without inserting and records in one batch", async () => {
    const database = new SqliteD1();
    const repo = new D1ViewCounterRepository(database.asBinding());
    await repo.get(post);
    await repo.getMany([post]);
    expect(database.tableCount("post_views")).toBe(0);
    expect(database.batchCalls).toEqual([]);
    await repo.record({
      postSlug: post,
      visitorHash: "visitor-a",
      utcDate: "2026-12-18",
    });
    expect(database.batchCalls).toEqual([2]);
    expect(database.tableCount("post_views")).toBe(1);
    expect(database.tableCount("post_view_uniques_daily")).toBe(1);
    await repo.record({
      postSlug: post,
      visitorHash: "visitor-a",
      utcDate: "2026-12-18",
    });
    expect(database.tableCount("post_view_uniques_daily")).toBe(1);
    expect(database.batchCalls).toEqual([2, 2]);
  });

  it("batches slug reads once they exceed one statement", async () => {
    const database = new SqliteD1();
    const repo = new D1ViewCounterRepository(database.asBinding());
    await repo.record({
      postSlug: "post-1",
      visitorHash: "visitor-a",
      utcDate: "2026-12-18",
    });
    const slugs = Array.from(
      { length: 41 },
      (_value, index) => `post-${index}`,
    );
    const counts = await repo.getMany(slugs);
    expect(database.batchCalls).toEqual([2, 2]);
    expect(counts).toHaveLength(41);
    expect(counts[1]).toEqual({
      postSlug: "post-1",
      total: 1,
      uniqueTotal: 1,
    });
    expect(counts[0]).toEqual({ postSlug: "post-0", total: 0, uniqueTotal: 0 });
    expect(counts[40]).toEqual({
      postSlug: "post-40",
      total: 0,
      uniqueTotal: 0,
    });
  });
});
