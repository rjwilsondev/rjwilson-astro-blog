import type { Fields, Level, LogEntry, Preset, PresetId } from "./types.ts";

interface Draft {
  offsetMs: number;
  level: Level;
  service: string;
  traceId: string;
  message: string;
  fields: Fields;
}

function row(
  offsetMs: number,
  level: Level,
  service: string,
  traceId: string,
  message: string,
  fields: Fields,
): Draft {
  return { offsetMs, level, service, traceId, message, fields };
}

function build(startIso: string, drafts: readonly Draft[]): LogEntry[] {
  const start = Date.parse(startIso);
  const ordered = [...drafts].sort((a, b) => a.offsetMs - b.offsetMs);
  return ordered.map((draft, index) => ({
    id: `log_${String(index + 1).padStart(2, "0")}`,
    ts: new Date(start + draft.offsetMs).toISOString(),
    level: draft.level,
    service: draft.service,
    traceId: draft.traceId,
    message: draft.message,
    fields: draft.fields,
  }));
}

const normal = build("2026-12-18T15:02:11.104Z", [
  row(0, "INFO", "edge", "tr_4f8a1c", "accepted GET /blog/welcome-to-my-blog", {
    method: "GET",
    path: "/blog/welcome-to-my-blog",
    colo: "iad",
    http: "h3",
  }),
  row(4, "DEBUG", "edge", "tr_4f8a1c", "resumed TLS session", {
    sni: "rjwilson.dev",
    tls: "1.3",
    resumed: true,
  }),
  row(11, "INFO", "gateway", "tr_4f8a1c", "routed request to api", {
    upstream: "api",
    region: "iad",
  }),
  row(18, "DEBUG", "cache", "tr_4f8a1c", "lookup post:welcome-to-my-blog", {
    key: "post:welcome-to-my-blog",
    ttl_s: 300,
  }),
  row(27, "INFO", "cache", "tr_4f8a1c", "cache hit", {
    key: "post:welcome-to-my-blog",
    age_s: 42,
  }),
  row(33, "INFO", "api", "tr_4f8a1c", "rendered post", {
    slug: "welcome-to-my-blog",
    dur_ms: 18,
    status: 200,
  }),
  row(41, "INFO", "edge", "tr_4f8a1c", "served 200", {
    status: 200,
    dur_ms: 41,
    bytes: 22184,
  }),
  row(80, "DEBUG", "edge", "tr_c0d33a", "accepted GET /_astro/global.css", {
    method: "GET",
    path: "/_astro/global.css",
    colo: "iad",
  }),
  row(88, "INFO", "cache", "tr_c0d33a", "immutable cache hit", {
    key: "global.css",
    status: 200,
  }),
  row(96, "INFO", "edge", "tr_c0d33a", "served 200", {
    status: 200,
    dur_ms: 16,
    bytes: 12440,
  }),
  row(140, "INFO", "edge", "tr_b71e90", "accepted GET /rss.xml", {
    method: "GET",
    path: "/rss.xml",
    colo: "iad",
  }),
  row(154, "DEBUG", "cache", "tr_b71e90", "cache miss", { key: "rss.xml" }),
  row(210, "INFO", "api", "tr_b71e90", "built feed", { items: 1, dur_ms: 64 }),
  row(420, "WARN", "gateway", "tr_b71e90", "slow upstream", {
    upstream: "api",
    dur_ms: 280,
    budget_ms: 200,
  }),
  row(436, "INFO", "edge", "tr_b71e90", "served 200", {
    status: 200,
    dur_ms: 296,
    bytes: 1840,
  }),
  row(510, "DEBUG", "worker", "tr_b71e90", "scheduled feed revalidation", {
    key: "rss.xml",
    in_s: 60,
  }),
]);

const retryStorm = build("2026-12-18T15:11:02.440Z", [
  row(0, "INFO", "edge", "tr_77aa02", "accepted POST /api/event", {
    method: "POST",
    path: "/api/event",
    colo: "iad",
  }),
  row(6, "DEBUG", "gateway", "tr_77aa02", "selected upstream", {
    upstream: "worker",
    attempt: 1,
  }),
  row(18, "INFO", "edge", "tr_77aa03", "accepted POST /api/event", {
    method: "POST",
    path: "/api/event",
    colo: "iad",
  }),
  row(24, "WARN", "worker", "tr_77aa02", "upstream reset", {
    attempt: 1,
    error: "connection reset",
  }),
  row(32, "WARN", "gateway", "tr_77aa02", "retry scheduled", {
    attempt: 1,
    backoff_ms: 40,
  }),
  row(40, "DEBUG", "gateway", "tr_77aa03", "selected upstream", {
    upstream: "worker",
    attempt: 1,
  }),
  row(70, "WARN", "worker", "tr_77aa03", "upstream reset", {
    attempt: 1,
    error: "connection reset",
  }),
  row(78, "WARN", "gateway", "tr_77aa03", "retry scheduled", {
    attempt: 1,
    backoff_ms: 40,
  }),
  row(88, "DEBUG", "gateway", "tr_77aa02", "retrying request", {
    attempt: 2,
    backoff_ms: 40,
  }),
  row(110, "WARN", "worker", "tr_77aa02", "upstream reset", {
    attempt: 2,
    error: "connection reset",
  }),
  row(118, "WARN", "gateway", "tr_77aa02", "retry scheduled", {
    attempt: 2,
    backoff_ms: 80,
  }),
  row(130, "DEBUG", "gateway", "tr_77aa03", "retrying request", {
    attempt: 2,
    backoff_ms: 40,
  }),
  row(160, "WARN", "worker", "tr_77aa03", "upstream reset", {
    attempt: 2,
    error: "connection reset",
  }),
  row(210, "WARN", "worker", "tr_77aa02", "upstream reset", {
    attempt: 3,
    error: "connection reset",
  }),
  row(220, "WARN", "gateway", "tr_77aa02", "retry scheduled", {
    attempt: 3,
    backoff_ms: 160,
  }),
  row(400, "ERROR", "worker", "tr_77aa02", "retry budget exhausted", {
    attempts: 4,
    budget: 4,
    error: "connection reset",
  }),
  row(412, "ERROR", "gateway", "tr_77aa02", "failed closed", {
    status: 503,
    upstream: "worker",
  }),
  row(424, "ERROR", "edge", "tr_77aa02", "served 503", {
    status: 503,
    dur_ms: 424,
  }),
  row(440, "ERROR", "worker", "tr_77aa03", "retry budget exhausted", {
    attempts: 3,
    budget: 3,
    error: "connection reset",
  }),
  row(452, "ERROR", "edge", "tr_77aa03", "served 503", {
    status: 503,
    dur_ms: 434,
  }),
]);

const dbTimeout = build("2026-12-18T15:18:44.010Z", [
  row(0, "INFO", "edge", "tr_db9011", "accepted GET /blog/welcome-to-my-blog", {
    method: "GET",
    path: "/blog/welcome-to-my-blog",
    colo: "iad",
  }),
  row(8, "INFO", "gateway", "tr_db9011", "routed request to api", {
    upstream: "api",
  }),
  row(16, "DEBUG", "cache", "tr_db9011", "cache miss", {
    key: "post:welcome-to-my-blog",
  }),
  row(24, "INFO", "api", "tr_db9011", "query posts by slug", {
    query: "posts.by_slug",
    slug: "welcome-to-my-blog",
  }),
  row(40, "DEBUG", "edge", "tr_91ab70", "accepted GET /healthz", {
    method: "GET",
    path: "/healthz",
  }),
  row(48, "INFO", "api", "tr_91ab70", "health ok", {
    status: 200,
    db: "skipped",
  }),
  row(55, "INFO", "edge", "tr_91ab70", "served 200", {
    status: 200,
    dur_ms: 15,
  }),
  row(150, "WARN", "db", "tr_db9011", "pool wait", {
    pool: "primary",
    wait_ms: 126,
    limit: 20,
  }),
  row(820, "ERROR", "db", "tr_db9011", "query timeout", {
    query: "posts.by_slug",
    timeout_ms: 800,
    pool: "primary",
  }),
  row(834, "WARN", "api", "tr_db9011", "retrying query", {
    attempt: 2,
    query: "posts.by_slug",
  }),
  row(860, "WARN", "db", "tr_db9011", "pool wait", {
    pool: "primary",
    wait_ms: 40,
    limit: 20,
  }),
  row(1680, "ERROR", "db", "tr_db9011", "query timeout", {
    query: "posts.by_slug",
    timeout_ms: 800,
    attempt: 2,
  }),
  row(1696, "ERROR", "api", "tr_db9011", "request failed", {
    status: 504,
    error: "db timeout",
  }),
  row(1704, "WARN", "cache", "tr_db9011", "stampede lock held", {
    key: "post:welcome-to-my-blog",
    wait_ms: 1680,
  }),
  row(1712, "ERROR", "gateway", "tr_db9011", "upstream timeout", {
    upstream: "api",
    status: 504,
  }),
  row(1720, "ERROR", "edge", "tr_db9011", "served 504", {
    status: 504,
    dur_ms: 1720,
  }),
]);

export const PRESETS: readonly Preset[] = [
  {
    id: "normal",
    label: "Normal traffic",
    detail: "Page view, cached CSS, and a slow feed build.",
    entries: normal,
  },
  {
    id: "retry-storm",
    label: "Retry storm",
    detail: "Two clients retry a worker that keeps resetting the connection.",
    entries: retryStorm,
  },
  {
    id: "db-timeout",
    label: "DB timeout cascade",
    detail: "A slug query times out and the failure climbs back to the edge.",
    entries: dbTimeout,
  },
];

export function presetById(id: PresetId): Preset {
  const found = PRESETS.find((preset) => preset.id === id);
  if (!found) throw new Error(`Unknown preset "${id}"`);
  return found;
}
