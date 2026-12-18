import { describe, expect, it } from "vitest";
import { createMemoryRepositories } from "../src/adapters/create-repositories.ts";

describe("memory repositories", () => {
  it("stores a comment without returning the email on the public list", async () => {
    const repos = createMemoryRepositories();
    const created = await repos.comments.insert({
      postSlug: "welcome-to-my-blog",
      authorName: "Ada",
      authorEmail: "ada@example.com",
      bodyMd: "Hello",
      bodyHtml: "<p>Hello</p>",
      status: "approved",
    });
    const page = await repos.comments.listApproved("welcome-to-my-blog", {
      limit: 50,
    });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.id).toBe(created.id);
    expect(page.items[0]).not.toHaveProperty("authorEmail");
    expect(await repos.comments.setStatus(created.id, "hidden")).toBe(true);
    expect(
      (await repos.comments.listApproved("welcome-to-my-blog", { limit: 50 }))
        .items,
    ).toHaveLength(0);
  });

  it("toggles a reaction for one visitor hash", async () => {
    const repos = createMemoryRepositories();
    const on = await repos.reactions.toggle({
      targetType: "post",
      targetId: "welcome-to-my-blog",
      kind: "like",
      visitorHash: "abc",
    });
    expect(on.active).toBe(true);
    expect(on.counts).toEqual([{ kind: "like", count: 1 }]);
    const off = await repos.reactions.toggle({
      targetType: "post",
      targetId: "welcome-to-my-blog",
      kind: "like",
      visitorHash: "abc",
    });
    expect(off.active).toBe(false);
    expect(off.counts).toEqual([]);
  });

  it("counts a view once per visitor per day and drops old dedupe rows", async () => {
    const repos = createMemoryRepositories();
    const first = await repos.views.record({
      postSlug: "welcome-to-my-blog",
      visitorHash: "abc",
      utcDate: "2026-12-18",
    });
    const second = await repos.views.record({
      postSlug: "welcome-to-my-blog",
      visitorHash: "abc",
      utcDate: "2026-12-18",
    });
    expect(first).toEqual({
      postSlug: "welcome-to-my-blog",
      total: 1,
      uniqueTotal: 1,
    });
    expect(second.total).toBe(2);
    expect(second.uniqueTotal).toBe(1);
    expect(await repos.views.purgeDailyUniquesBefore("2026-12-19")).toBe(1);
  });
});
