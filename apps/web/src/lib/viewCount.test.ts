import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  VISITOR_ID_HEADER,
  VISITOR_ID_STORAGE_KEY,
  type VisitorIdStorage,
} from "@rjwilson/shared";
import {
  VIEW_DEDUPE_WINDOW_MS,
  VIEW_SEEN_STORAGE_KEY,
  formatViewCount,
  readSeenAt,
  resolveApiBase,
  shouldRecordView,
  syncPostViews,
  writeSeenAt,
  type ViewHost,
  type ViewSeenStore,
} from "./viewCount.ts";

const slug = "welcome-to-my-blog";
const visitorId = "6b9c1c3e-8f2a-4d5b-9c1e-2a4b6d8f0e12";

function store(
  initial?: Record<string, string>,
): ViewSeenStore & VisitorIdStorage {
  const values = new Map(Object.entries(initial ?? {}));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function counterDoc(options?: {
  apiBase?: string;
  slug?: string;
  visibilityState?: string;
  prerendering?: boolean;
  connected?: boolean;
}): ViewHost & {
  root: {
    dataset: { bound?: string; slug?: string; apiBase?: string };
    hidden: boolean;
    isConnected: boolean;
  };
  label: { textContent: string | null };
  emit: () => void;
} {
  const label = { textContent: null as string | null };
  const root = {
    dataset: {
      apiBase: options?.apiBase ?? "http://127.0.0.1:8787/",
      slug: options?.slug ?? slug,
    },
    hidden: true,
    isConnected: options?.connected ?? true,
    querySelector(selector: string) {
      return selector === "[data-view-label]" ? label : null;
    },
  };
  const listeners = new Set<() => void>();
  return {
    visibilityState: options?.visibilityState ?? "visible",
    prerendering: options?.prerendering ?? false,
    root,
    label,
    querySelector(selector: string) {
      return selector === "[data-view-counter]" ? root : null;
    },
    addEventListener(_type: string, listener: () => void) {
      listeners.add(listener);
    },
    removeEventListener(_type: string, listener: () => void) {
      listeners.delete(listener);
    },
    emit() {
      for (const listener of [...listeners]) listener();
    },
  };
}

describe("view count helpers", () => {
  it("formats a labeled count and compacts large numbers", () => {
    assert.equal(formatViewCount(0), "0 views");
    assert.equal(formatViewCount(1), "1 view");
    assert.equal(formatViewCount(2), "2 views");
    assert.equal(formatViewCount(1200), "1.2k views");
    assert.equal(formatViewCount(1000), "1k views");
    assert.equal(formatViewCount(12500), "12.5k views");
  });

  it("treats a blank API base as unset", () => {
    assert.equal(resolveApiBase(undefined), null);
    assert.equal(resolveApiBase("  "), null);
    assert.equal(
      resolveApiBase("http://127.0.0.1:8787/"),
      "http://127.0.0.1:8787",
    );
  });

  it("records again at the end of the dedupe window", () => {
    assert.equal(shouldRecordView(null, 1_000), true);
    assert.equal(
      shouldRecordView(1_000, 1_000 + VIEW_DEDUPE_WINDOW_MS - 1),
      false,
    );
    assert.equal(shouldRecordView(1_000, 1_000 + VIEW_DEDUPE_WINDOW_MS), true);
  });

  it("ignores a corrupt seen map and drops expired slugs", () => {
    const broken = store({ [VIEW_SEEN_STORAGE_KEY]: "{not json" });
    assert.equal(readSeenAt(broken, slug), null);
    const seen = store();
    writeSeenAt(seen, slug, 1_000, 1_000);
    writeSeenAt(seen, "older-post", 5_000, 1_000);
    assert.equal(readSeenAt(seen, slug), null);
    assert.equal(readSeenAt(seen, "older-post"), 5_000);
  });
});

describe("syncPostViews", () => {
  it("does nothing when the API base is unset", async () => {
    const doc = counterDoc({ apiBase: " " });
    let called = false;
    await syncPostViews(doc, {
      fetch: async () => {
        called = true;
        return jsonResponse({});
      },
    });
    assert.equal(called, false);
    assert.equal(doc.root.hidden, true);
  });

  it("posts one beacon with the stored visitor id and then only reads", async () => {
    const seen = store({ [VISITOR_ID_STORAGE_KEY]: visitorId });
    const doc = counterDoc();
    const calls: Array<{
      method: string;
      visitor: string | null;
      url: string;
    }> = [];
    let now = 10_000;
    const deps = {
      storage: seen,
      seen,
      now: () => now,
      fetch: async (url: string, init: RequestInit) => {
        calls.push({
          method: init.method ?? "GET",
          visitor: new Headers(init.headers).get(VISITOR_ID_HEADER),
          url,
        });
        return jsonResponse({
          postSlug: slug,
          total: calls.filter((call) => call.method === "POST").length,
          uniqueTotal: 1,
        });
      },
    };
    await syncPostViews(doc, deps);
    await syncPostViews(doc, deps);
    const again = counterDoc();
    await syncPostViews(again, deps);
    now += VIEW_DEDUPE_WINDOW_MS;
    const later = counterDoc();
    await syncPostViews(later, deps);

    assert.deepEqual(
      calls.map((call) => call.method),
      ["POST", "GET", "POST"],
    );
    assert.equal(calls[0]?.visitor, visitorId);
    assert.equal(calls[1]?.visitor, null);
    assert.equal(calls[0]?.url, `http://127.0.0.1:8787/api/v1/views/${slug}`);
    assert.equal(doc.label.textContent, "1 view");
    assert.equal(doc.root.hidden, false);
    assert.equal(again.label.textContent, "1 view");
    assert.equal(later.label.textContent, "2 views");
  });

  it("waits until the document is visible before fetching", async () => {
    const doc = counterDoc({ visibilityState: "hidden", prerendering: true });
    let called = false;
    const pending = syncPostViews(doc, {
      storage: store({ [VISITOR_ID_STORAGE_KEY]: visitorId }),
      seen: store(),
      fetch: async () => {
        called = true;
        return jsonResponse({ postSlug: slug, total: 4, uniqueTotal: 2 });
      },
    });
    await Promise.resolve();
    assert.equal(called, false);
    doc.prerendering = false;
    doc.visibilityState = "visible";
    doc.emit();
    await pending;
    assert.equal(called, true);
    assert.equal(doc.label.textContent, "4 views");
  });

  it("shows a cached count when recording is unavailable and does not dedupe that miss", async () => {
    const seen = store({ [VISITOR_ID_STORAGE_KEY]: visitorId });
    const doc = counterDoc();
    const methods: string[] = [];
    await syncPostViews(doc, {
      storage: seen,
      seen,
      fetch: async (_url, init) => {
        const method = init.method ?? "GET";
        methods.push(method);
        if (method === "POST") return jsonResponse({ error: "off" }, 503);
        return jsonResponse({ postSlug: slug, total: 8, uniqueTotal: 3 });
      },
    });
    assert.deepEqual(methods, ["POST", "GET"]);
    assert.equal(doc.label.textContent, "8 views");
    assert.equal(readSeenAt(seen, slug), null);

    const methodsOnMiss: string[] = [];
    const missed = counterDoc();
    await syncPostViews(missed, {
      storage: seen,
      seen,
      fetch: async (_url, init) => {
        methodsOnMiss.push(init.method ?? "GET");
        return jsonResponse({}, 404);
      },
    });
    assert.deepEqual(methodsOnMiss, ["POST"]);
    assert.equal(missed.root.hidden, true);
  });
});
