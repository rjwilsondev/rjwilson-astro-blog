import { describe, expect, it } from "vitest";
import {
  D1CommentRepository,
  purgeOldSpam,
} from "../src/adapters/d1/comment-repository.ts";
import { MemoryCommentRepository } from "../src/adapters/memory/comment-repository.ts";
import type { CommentRepository } from "../src/ports/repositories.ts";
import { createCommentsD1 } from "./sqlite-d1.ts";

function tickingClock(start = "2026-01-01T00:00:00.000Z"): () => Date {
  let time = Date.parse(start);
  return () => {
    const current = new Date(time);
    time += 1000;
    return current;
  };
}

function exercise(
  name: string,
  create: (clock: () => Date) => CommentRepository,
) {
  describe(name, () => {
    it("hides email, hash, and flags on the public list and pages without skipping", async () => {
      const comments = create(tickingClock());
      const first = await comments.insert({
        postSlug: "welcome-to-my-blog",
        authorName: "Ada",
        authorEmail: "ada@example.com",
        authorHash: "hash-ada",
        bodyMd: "Hello",
        bodyHtml: "<p>Hello</p>",
        status: "approved",
        flags: "secret",
      });
      const second = await comments.insert({
        postSlug: "welcome-to-my-blog",
        authorName: "Grace",
        bodyMd: "Next",
        bodyHtml: "<p>Next</p>",
        status: "approved",
      });
      const third = await comments.insert({
        postSlug: "welcome-to-my-blog",
        authorName: "Lin",
        bodyMd: "Last",
        bodyHtml: "<p>Last</p>",
        status: "pending",
      });
      await comments.insert({
        postSlug: "other-post",
        authorName: "Other",
        bodyMd: "Elsewhere",
        bodyHtml: "<p>Elsewhere</p>",
        status: "approved",
      });

      const page = await comments.listApproved("welcome-to-my-blog", {
        limit: 1,
      });
      expect(page.items.map((item) => item.id)).toEqual([first.id]);
      expect(page.nextCursor).toBe(first.id);
      expect(page.items[0]).not.toHaveProperty("authorEmail");
      expect(page.items[0]).not.toHaveProperty("authorHash");
      expect(page.items[0]).not.toHaveProperty("flags");

      const rest = await comments.listApproved("welcome-to-my-blog", {
        limit: 10,
        cursor: page.nextCursor,
      });
      expect(rest.items.map((item) => item.id)).toEqual([second.id]);
      expect(rest.nextCursor).toBeNull();
      expect(third.status).toBe("pending");
    });

    it("lists one status for moderators, newest first, and updates or deletes", async () => {
      const comments = create(tickingClock());
      const older = await comments.insert({
        postSlug: "welcome-to-my-blog",
        authorName: "Ada",
        authorEmail: "ada@example.com",
        bodyMd: "Older",
        bodyHtml: "<p>Older</p>",
      });
      const newer = await comments.insert({
        postSlug: "welcome-to-my-blog",
        authorName: "Grace",
        bodyMd: "Newer",
        bodyHtml: "<p>Newer</p>",
        flags: "hell",
      });
      const pending = await comments.listByStatus("pending", { limit: 10 });
      expect(pending.items.map((item) => item.id)).toEqual([
        newer.id,
        older.id,
      ]);
      expect(pending.items[1]?.authorEmail).toBe("ada@example.com");
      expect(pending.items[0]?.flags).toBe("hell");

      expect(await comments.setStatus(older.id, "hidden")).toBe(true);
      expect(await comments.setStatus("missing", "approved")).toBe(false);
      expect(
        (await comments.listByStatus("hidden", { limit: 10 })).items.map(
          (item) => item.id,
        ),
      ).toEqual([older.id]);

      const reply = await comments.insert({
        postSlug: "welcome-to-my-blog",
        parentId: newer.id,
        authorName: "Lin",
        bodyMd: "Reply",
        bodyHtml: "<p>Reply</p>",
        status: "approved",
      });
      expect(await comments.delete(newer.id)).toBe(true);
      expect(await comments.delete(newer.id)).toBe(false);
      const approved = await comments.listApproved("welcome-to-my-blog", {
        limit: 10,
      });
      expect(approved.items.map((item) => item.id)).toEqual([reply.id]);
      expect(approved.items[0]?.parentId).toBeNull();
    });

    it("restarts when the cursor is not in the filtered list", async () => {
      const comments = create(tickingClock());
      const kept = await comments.insert({
        postSlug: "welcome-to-my-blog",
        authorName: "Ada",
        bodyMd: "Hello",
        bodyHtml: "<p>Hello</p>",
        status: "approved",
      });
      const page = await comments.listApproved("welcome-to-my-blog", {
        limit: 10,
        cursor: "does-not-exist",
      });
      expect(page.items.map((item) => item.id)).toEqual([kept.id]);
    });
  });
}

exercise(
  "memory comment repository",
  (clock) => new MemoryCommentRepository(clock),
);
exercise(
  "d1 comment repository",
  (clock) => new D1CommentRepository(createCommentsD1(), clock),
);

describe("purgeOldSpam", () => {
  it("deletes a small batch of old spam and leaves everything else", async () => {
    const db = createCommentsD1();
    const comments = new D1CommentRepository(
      db,
      tickingClock("2026-01-01T00:00:00.000Z"),
    );
    const oldSpam = await comments.insert({
      postSlug: "welcome-to-my-blog",
      authorName: "Ada",
      bodyMd: "spam",
      bodyHtml: "<p>spam</p>",
      status: "spam",
    });
    const oldApproved = await comments.insert({
      postSlug: "welcome-to-my-blog",
      authorName: "Grace",
      bodyMd: "keep",
      bodyHtml: "<p>keep</p>",
      status: "approved",
    });
    const recent = new D1CommentRepository(
      db,
      tickingClock("2026-05-20T00:00:00.000Z"),
    );
    const newSpam = await recent.insert({
      postSlug: "welcome-to-my-blog",
      authorName: "Lin",
      bodyMd: "later",
      bodyHtml: "<p>later</p>",
      status: "spam",
    });

    const removed = await purgeOldSpam(db, "2026-05-02T00:00:00.000Z", 50);
    expect(removed).toBe(1);
    expect(await comments.listByStatus("spam", { limit: 10 })).toMatchObject({
      items: [expect.objectContaining({ id: newSpam.id })],
    });
    expect(
      await comments.listApproved("welcome-to-my-blog", { limit: 10 }),
    ).toMatchObject({
      items: [expect.objectContaining({ id: oldApproved.id })],
    });
    expect(oldSpam.id).not.toBe(newSpam.id);
  });
});
