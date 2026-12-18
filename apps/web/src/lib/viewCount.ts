import { VISITOR_ID_HEADER } from "@rjwilson/shared/headers";
import {
  readOrCreateVisitorId,
  type VisitorIdStorage,
} from "@rjwilson/shared/visitor";

/** Same-browser reloads inside this window do not POST again. */
export const VIEW_DEDUPE_WINDOW_MS = 30 * 60 * 1000;

/** localStorage map of slug -> last counted timestamp. */
export const VIEW_SEEN_STORAGE_KEY = "rjwilson.view-seen";

export interface ViewSeenStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ViewHost {
  querySelector(selectors: string): unknown;
  visibilityState?: string;
  prerendering?: boolean;
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

interface ViewCounterNode {
  dataset: { bound?: string; slug?: string; apiBase?: string };
  hidden: boolean;
  isConnected?: boolean;
  querySelector(selectors: string): { textContent: string | null } | null;
}

export interface ViewCountPayload {
  postSlug: string;
  total: number;
  uniqueTotal: number;
}

export interface ViewCountDependencies {
  fetch: (input: string, init: RequestInit) => Promise<Response>;
  storage: VisitorIdStorage | null;
  seen: ViewSeenStore | null;
  now: () => number;
  waitUntilVisible: (doc: ViewHost) => Promise<void>;
}

/** Blank means the site has no API configured. Do not call the default origin. */
export function resolveApiBase(
  value: string | null | undefined,
): string | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return null;
  return trimmed.replace(/\/+$/, "");
}

export function formatViewCount(total: number): string {
  const safe = Number.isFinite(total) ? Math.max(0, Math.trunc(total)) : 0;
  const noun = safe === 1 ? "view" : "views";
  return `${formatCompactCount(safe)} ${noun}`;
}

export function formatCompactCount(total: number): string {
  if (total < 1000) return new Intl.NumberFormat("en-US").format(total);
  const units = [
    { size: 1_000, suffix: "k" },
    { size: 1_000_000, suffix: "m" },
    { size: 1_000_000_000, suffix: "b" },
  ];
  let chosen = units[0]!;
  for (const unit of units) {
    if (total >= unit.size) chosen = unit;
  }
  const scaled = total / chosen.size;
  const digits = scaled < 100 ? 1 : 0;
  let rounded = Number(scaled.toFixed(digits));
  if (rounded >= 1000) {
    const next = units[units.indexOf(chosen) + 1];
    if (next) {
      rounded = Number((total / next.size).toFixed(1));
      return `${rounded}${next.suffix}`;
    }
  }
  return `${rounded}${chosen.suffix}`;
}

export function readSeenAt(
  storage: ViewSeenStore,
  slug: string,
): number | null {
  const value = readSeenMap(storage)[slug];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function writeSeenAt(
  storage: ViewSeenStore,
  slug: string,
  now: number,
  windowMs = VIEW_DEDUPE_WINDOW_MS,
): void {
  const next: Record<string, number> = {};
  for (const [key, value] of Object.entries(readSeenMap(storage))) {
    if (typeof value === "number" && now - value < windowMs) {
      next[key] = value;
    }
  }
  next[slug] = now;
  storage.setItem(VIEW_SEEN_STORAGE_KEY, JSON.stringify(next));
}

/** True when this browser has not counted the post inside the dedupe window. */
export function shouldRecordView(
  seenAt: number | null,
  now: number,
  windowMs = VIEW_DEDUPE_WINDOW_MS,
): boolean {
  if (seenAt == null || !Number.isFinite(seenAt)) return true;
  return now - seenAt >= windowMs;
}

/**
 * Show the post's view count and POST one beacon per slug per dedupe window.
 * `astro:page-load` may call this twice for one swap. The root's `data-bound`
 * flag makes the second call a no-op so ClientRouter does not double-count.
 */
export async function syncPostViews(
  doc: ViewHost,
  overrides: Partial<ViewCountDependencies> = {},
): Promise<void> {
  const root = readCounter(doc.querySelector("[data-view-counter]"));
  if (!root || root.dataset.bound === "true") return;
  root.dataset.bound = "true";

  const apiBase = resolveApiBase(root.dataset.apiBase);
  const slug = root.dataset.slug?.trim() ?? "";
  if (!apiBase || !slug || !stillConnected(root)) return;

  const deps = dependencies(overrides);
  await deps.waitUntilVisible(doc);
  if (!stillConnected(root)) return;

  const record = shouldRecordView(
    deps.seen ? readSeenAt(deps.seen, slug) : null,
    deps.now(),
  );
  const loaded = await loadCount(deps, apiBase, slug, record);
  if (!loaded) return;
  if (loaded.recorded && deps.seen) {
    try {
      writeSeenAt(deps.seen, slug, deps.now());
    } catch {
      // A full or blocked store still showed the count. The next visit may POST again.
    }
  }
  const label = root.querySelector("[data-view-label]");
  if (label) label.textContent = formatViewCount(loaded.count.total);
  root.hidden = false;
}

function dependencies(
  overrides: Partial<ViewCountDependencies>,
): ViewCountDependencies {
  return {
    fetch: overrides.fetch ?? ((input, init) => fetch(input, init)),
    storage:
      overrides.storage === undefined ? browserStorage() : overrides.storage,
    seen: overrides.seen === undefined ? browserStorage() : overrides.seen,
    now: overrides.now ?? (() => Date.now()),
    waitUntilVisible: overrides.waitUntilVisible ?? waitUntilVisible,
  };
}

type SendResult =
  | { kind: "count"; count: ViewCountPayload }
  | { kind: "retry" }
  | { kind: "stop" };

async function loadCount(
  deps: ViewCountDependencies,
  apiBase: string,
  slug: string,
  record: boolean,
): Promise<{ count: ViewCountPayload; recorded: boolean } | null> {
  if (record) {
    const posted = await send(deps, apiBase, slug, "POST");
    if (posted.kind === "count") {
      return { count: posted.count, recorded: true };
    }
    if (posted.kind === "stop") return null;
  }
  const read = await send(deps, apiBase, slug, "GET");
  if (read.kind !== "count") return null;
  return { count: read.count, recorded: false };
}

async function send(
  deps: ViewCountDependencies,
  apiBase: string,
  slug: string,
  method: "GET" | "POST",
): Promise<SendResult> {
  const headers = new Headers({ Accept: "application/json" });
  if (method === "POST") {
    headers.set(VISITOR_ID_HEADER, readOrCreateVisitorId(deps.storage));
  }
  let response: Response;
  try {
    response = await deps.fetch(
      `${apiBase}/api/v1/views/${encodeURIComponent(slug)}`,
      {
        method,
        headers,
        credentials: "omit",
        keepalive: method === "POST",
        cache: method === "GET" ? "default" : "no-store",
      },
    );
  } catch {
    return { kind: "retry" };
  }
  if (response.status === 400 || response.status === 404)
    return { kind: "stop" };
  if (!response.ok) return { kind: "retry" };
  const count = await readPayload(response);
  if (!count) return { kind: "retry" };
  return { kind: "count", count };
}

async function readPayload(
  response: Response,
): Promise<ViewCountPayload | null> {
  try {
    const body = (await response.json()) as Partial<ViewCountPayload>;
    if (typeof body.total !== "number" || !Number.isFinite(body.total)) {
      return null;
    }
    return {
      postSlug: typeof body.postSlug === "string" ? body.postSlug : "",
      total: body.total,
      uniqueTotal:
        typeof body.uniqueTotal === "number" &&
        Number.isFinite(body.uniqueTotal)
          ? body.uniqueTotal
          : 0,
    };
  } catch {
    return null;
  }
}

function waitUntilVisible(doc: ViewHost): Promise<void> {
  if (isVisible(doc)) return Promise.resolve();
  if (!doc.addEventListener || !doc.removeEventListener) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const done = () => {
      if (!isVisible(doc)) return;
      doc.removeEventListener?.("visibilitychange", done);
      resolve();
    };
    doc.addEventListener?.("visibilitychange", done);
  });
}

function isVisible(doc: ViewHost): boolean {
  if (doc.prerendering) return false;
  return (doc.visibilityState ?? "visible") === "visible";
}

function stillConnected(node: { isConnected?: boolean }): boolean {
  return node.isConnected !== false;
}

function readCounter(node: unknown): ViewCounterNode | null {
  if (!node || typeof node !== "object") return null;
  if (!("dataset" in node) || !("querySelector" in node)) return null;
  return node as ViewCounterNode;
}

function readSeenMap(storage: ViewSeenStore): Record<string, unknown> {
  try {
    const raw = storage.getItem(VIEW_SEEN_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, unknown>;
  } catch {
    return {};
  }
}

function browserStorage(): ViewSeenStore | null {
  const candidate = (globalThis as { localStorage?: ViewSeenStore })
    .localStorage;
  if (!candidate || typeof candidate.getItem !== "function") return null;
  return candidate;
}
