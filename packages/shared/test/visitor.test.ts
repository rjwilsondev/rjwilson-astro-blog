import { describe, expect, it } from "vitest";
import {
  VISITOR_ID_STORAGE_KEY,
  createVisitorId,
  hashVisitorKey,
  isVisitorId,
  readOrCreateVisitorId,
} from "../src/index.ts";
import type { VisitorIdStorage } from "../src/index.ts";

function memoryStorage(
  initial?: string,
): VisitorIdStorage & { value: string | null } {
  const store: { value: string | null } = { value: initial ?? null };
  return {
    get value() {
      return store.value;
    },
    getItem() {
      return store.value;
    },
    setItem(_key: string, value: string) {
      store.value = value;
    },
  };
}

describe("visitor id", () => {
  it("stores a random id and reuses it", () => {
    const storage = memoryStorage();
    const first = readOrCreateVisitorId(storage);
    const second = readOrCreateVisitorId(storage);
    expect(isVisitorId(first)).toBe(true);
    expect(second).toBe(first);
    expect(storage.getItem(VISITOR_ID_STORAGE_KEY)).toBe(first);
  });

  it("replaces a stored value that is not a uuid", () => {
    const storage = memoryStorage("not-a-visitor");
    const id = readOrCreateVisitorId(storage);
    expect(isVisitorId(id)).toBe(true);
    expect(id).not.toBe("not-a-visitor");
  });

  it("returns an id when storage is unavailable", () => {
    expect(isVisitorId(readOrCreateVisitorId(null))).toBe(true);
  });

  it("returns an id when storage throws", () => {
    const storage: VisitorIdStorage = {
      getItem() {
        throw new Error("denied");
      },
      setItem() {
        throw new Error("denied");
      },
    };
    expect(isVisitorId(readOrCreateVisitorId(storage))).toBe(true);
  });

  it("creates a uuid", () => {
    expect(isVisitorId(createVisitorId())).toBe(true);
  });
});

describe("hashVisitorKey", () => {
  const secret = "test-secret";
  const visitorId = "6b9c1c3e-8f2a-4d5b-9c1e-2a4b6d8f0e12";

  it("returns a stable keyed hash of the visitor id", async () => {
    const first = await hashVisitorKey({
      secret,
      visitorId,
      ip: "203.0.113.5",
      userAgent: "Test",
      utcDate: "2026-12-18",
    });
    const second = await hashVisitorKey({
      secret,
      visitorId,
      utcDate: "2026-12-19",
    });
    expect(first.source).toBe("visitor");
    expect(first.key).toMatch(/^[0-9a-f]{32}$/);
    expect(first.key).toBe(second.key);
    expect(first.key).not.toBe(visitorId);
  });

  it("changes the hash when the secret changes", async () => {
    const first = await hashVisitorKey({
      secret,
      visitorId,
      utcDate: "2026-12-18",
    });
    const second = await hashVisitorKey({
      secret: "other-secret",
      visitorId,
      utcDate: "2026-12-18",
    });
    expect(first.key).not.toBe(second.key);
  });

  it("falls back to ip, user agent, and utc date", async () => {
    const first = await hashVisitorKey({
      secret,
      ip: "203.0.113.5",
      userAgent: "Test",
      utcDate: "2026-12-18",
    });
    const sameDay = await hashVisitorKey({
      secret,
      visitorId: "short",
      ip: "203.0.113.5",
      userAgent: "Test",
      utcDate: "2026-12-18",
    });
    const nextDay = await hashVisitorKey({
      secret,
      ip: "203.0.113.5",
      userAgent: "Test",
      utcDate: "2026-12-19",
    });
    expect(first.source).toBe("fallback");
    expect(first.key).toBe(sameDay.key);
    expect(first.key).not.toBe(nextDay.key);
  });

  it("refuses to hash with an empty secret", async () => {
    await expect(
      hashVisitorKey({ secret: "", utcDate: "2026-12-18" }),
    ).rejects.toThrow(/VISITOR_HASH_SECRET/);
  });
});
