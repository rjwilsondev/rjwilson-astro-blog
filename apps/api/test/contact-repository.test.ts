import { afterEach, describe, expect, it } from "vitest";
import { D1ContactSubmissionRepository } from "../src/adapters/d1/contact-repository.ts";
import { MemoryContactSubmissionRepository } from "../src/adapters/memory/contact-repository.ts";
import { contactTime } from "../src/adapters/contact-time.ts";
import type { ContactSubmissionRepository } from "../src/ports/repositories.ts";
import { createContactTestDatabase } from "./d1-shim.ts";

const originalNow = contactTime.now;

afterEach(() => {
  contactTime.now = originalNow;
});

function at(iso: string): void {
  contactTime.now = () => new Date(iso);
}

async function seed(repo: ContactSubmissionRepository): Promise<string[]> {
  const stamps = [
    "2026-04-01T00:00:00.000Z",
    "2026-05-01T00:00:00.000Z",
    "2026-06-01T00:00:00.000Z",
  ];
  const ids: string[] = [];
  for (const [index, stamp] of stamps.entries()) {
    at(stamp);
    const row = await repo.insert({
      name: `Person ${index + 1}`,
      email: `person${index + 1}@example.com`,
      subject: index === 0 ? "" : `Subject ${index + 1}`,
      message: `Message number ${index + 1} is long enough.`,
      visitorHash: `hash-${index + 1}`,
    });
    ids.push(row.id);
    expect(row.emailStatus).toBe("pending");
    expect(row.status).toBe("new");
    expect(row.createdAt).toBe(stamp);
  }
  return ids;
}

function exercise(
  label: string,
  create: () => ContactSubmissionRepository,
): void {
  describe(label, () => {
    it("lists newest first and pages without skipping a row", async () => {
      const repo = create();
      const ids = await seed(repo);
      const first = await repo.list({ limit: 2 });
      expect(first.items.map((item) => item.id)).toEqual([ids[2], ids[1]]);
      expect(first.items[0]?.subject).toBe("Subject 3");
      expect(first.nextCursor).toBe(ids[1]);
      const second = await repo.list({ limit: 2, cursor: first.nextCursor });
      expect(second.items.map((item) => item.id)).toEqual([ids[0]]);
      expect(second.items[0]?.subject).toBeNull();
      expect(second.nextCursor).toBeNull();
      const seen = [...first.items, ...second.items].map((item) => item.id);
      expect(seen).toEqual([ids[2], ids[1], ids[0]]);
    });

    it("starts over when the cursor is unknown", async () => {
      const repo = create();
      const ids = await seed(repo);
      const page = await repo.list({ limit: 1, cursor: "missing" });
      expect(page.items[0]?.id).toBe(ids[2]);
    });

    it("updates review status and email status", async () => {
      const repo = create();
      const [id] = await seed(repo);
      expect(id).toBeTruthy();
      expect(await repo.setStatus(id!, "read")).toBe(true);
      expect(await repo.setStatus("missing", "spam")).toBe(false);
      expect(await repo.markEmailStatus(id!, "failed", "retry:500:error")).toBe(
        true,
      );
      expect(await repo.markEmailStatus("missing", "sent", null)).toBe(false);
      const stored = (await repo.list({ limit: 10 })).items.find(
        (item) => item.id === id,
      );
      expect(stored?.status).toBe("read");
      expect(stored?.emailStatus).toBe("failed");
      expect(stored?.emailError).toBe("retry:500:error");
    });

    it("queues retryable mail and deletes rows older than the cutoff", async () => {
      const repo = create();
      const ids = await seed(repo);
      await repo.markEmailStatus(ids[2]!, "sent", null);
      await repo.markEmailStatus(ids[1]!, "failed", "permanent:422:rejected");
      await repo.markEmailStatus(
        ids[0]!,
        "failed",
        "quota:daily_quota_exceeded",
      );
      const queue = await repo.listEmailQueue(20);
      expect(queue.map((item) => item.id)).toEqual([ids[0]]);

      const removed = await repo.deleteCreatedBefore(
        "2026-05-15T00:00:00.000Z",
      );
      expect(removed).toBe(2);
      const left = await repo.list({ limit: 10 });
      expect(left.items.map((item) => item.id)).toEqual([ids[2]]);
      expect(await repo.deleteCreatedBefore("1970-01-01T00:00:00.000Z")).toBe(
        0,
      );
    });
  });
}

exercise(
  "memory contact repository",
  () => new MemoryContactSubmissionRepository(),
);

exercise("D1 contact repository", () => {
  return new D1ContactSubmissionRepository(createContactTestDatabase());
});
