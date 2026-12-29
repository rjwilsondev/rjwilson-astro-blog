import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  compileSearch,
  correlatedServices,
  countByLevel,
  filterLogs,
  INVALID_REGEX,
  type CompiledSearch,
} from "./filter.ts";
import {
  formatClock,
  formatEntryJson,
  formatLogfmt,
  formatNdjson,
  toRecord,
} from "./format.ts";
import {
  BURST_LINES,
  initialPlayback,
  intervalMs,
  playStep,
  resetPlayback,
  reveal,
  setSpeed,
  SNAPSHOT_LINES,
  stepPlayback,
  STEP_LINES,
} from "./playback.ts";
import { PRESETS, presetById } from "./presets.ts";
import { LEVELS, type LogEntry } from "./types.ts";

function entry(overrides: Partial<LogEntry> = {}): LogEntry {
  return {
    id: "log_01",
    ts: "2026-12-18T15:02:11.104Z",
    level: "ERROR",
    service: "db",
    traceId: "tr_db9011",
    message: "query timeout",
    fields: { query: "posts.by_slug", timeout_ms: 800, pool: "primary" },
    ...overrides,
  };
}

function passing(
  search: CompiledSearch,
): Extract<CompiledSearch, { ok: true }> {
  assert.equal(search.ok, true);
  if (!search.ok) throw new Error("expected a valid search");
  return search;
}

describe("logfmt, JSON, and clocks", () => {
  it("writes level=error and quotes values that contain spaces", () => {
    const line = formatLogfmt(entry());
    assert.match(line, /^ts=2026-12-18T15:02:11\.104Z /);
    assert.match(line, /level=error service=db trace=tr_db9011/);
    assert.match(line, /msg="query timeout"/);
    assert.match(line, /pool=primary query=posts\.by_slug timeout_ms=800/);
  });

  it("quotes empty strings, booleans, and nulls without throwing", () => {
    const line = formatLogfmt(
      entry({
        message: 'say "hi"',
        fields: { note: "", resumed: true, upstream: null, attempt: 2 },
      }),
    );
    assert.match(line, /msg="say \\"hi\\""/);
    assert.match(line, /note=""/);
    assert.match(line, /resumed=true/);
    assert.match(line, /upstream=null/);
    assert.match(line, /attempt=2/);
  });

  it("emits NDJSON with a stable key order", () => {
    const rows = [
      entry(),
      entry({ id: "log_02", level: "INFO", message: "served 200" }),
    ];
    const lines = formatNdjson(rows).split("\n");
    assert.equal(lines.length, 2);
    assert.deepEqual(Object.keys(JSON.parse(lines[0] ?? "{}")), [
      "id",
      "ts",
      "level",
      "service",
      "traceId",
      "message",
      "fields",
    ]);
    assert.equal(formatEntryJson(rows[0]!, true).includes("\n"), true);
    assert.deepEqual(JSON.parse(formatEntryJson(rows[0]!)), toRecord(rows[0]!));
  });

  it("reads the clock out of an ISO timestamp", () => {
    assert.equal(formatClock("2026-12-18T15:02:11.104Z"), "15:02:11.104");
    assert.equal(formatClock("not-a-timestamp"), "not-a-timestamp");
  });
});

describe("filtering, search, and trace correlation", () => {
  const rows = presetById("db-timeout").entries;

  it("filters levels and services without reordering the stream", () => {
    const errors = filterLogs(rows, {
      levels: ["ERROR"],
      services: null,
      traceId: null,
      search: compileSearch("", "text"),
    });
    assert.ok(errors.length >= 4);
    assert.ok(errors.every((row) => row.level === "ERROR"));
    const dbOnly = filterLogs(rows, {
      levels: [...LEVELS],
      services: ["db"],
      traceId: null,
      search: compileSearch("", "text"),
    });
    assert.ok(dbOnly.length >= 3);
    assert.ok(dbOnly.every((row) => row.service === "db"));
    assert.deepEqual(
      filterLogs(rows, {
        levels: [],
        services: null,
        traceId: null,
        search: compileSearch("", "text"),
      }),
      [],
    );
  });

  it("matches a case-insensitive substring across fields", () => {
    const search = passing(compileSearch("TIMEOUT_MS", "text"));
    const matched = rows.filter((row) => search.test(row));
    assert.ok(matched.length >= 2);
    assert.ok(matched.every((row) => row.fields.timeout_ms === 800));
  });

  it("treats slash-delimited text as a literal substring", () => {
    const search = passing(compileSearch("/healthz/", "text"));
    assert.equal(
      search.test(entry({ message: "accepted GET /healthz/" })),
      true,
    );
    assert.equal(search.test(entry({ message: "query timeout" })), false);
  });

  it("compiles /pattern/flags and ignores the stateful g flag", () => {
    const sensitive = passing(compileSearch("/error/", "regex"));
    assert.equal(
      sensitive.test(entry({ level: "ERROR", message: "nope" })),
      false,
    );
    const insensitive = passing(compileSearch("/error/gi", "regex"));
    const first = entry({ id: "a", level: "ERROR", message: "nope" });
    const second = entry({ id: "b", level: "ERROR", message: "nope" });
    assert.equal(insensitive.test(first), true);
    assert.equal(insensitive.test(second), true);
    const raw = passing(compileSearch("posts\\.by_slug", "regex"));
    assert.equal(raw.test(entry()), true);
  });

  it("reports an invalid regular expression instead of throwing", () => {
    for (const pattern of ["(", "*", "/[/", "/foo/zz"]) {
      const search = compileSearch(pattern, "regex");
      assert.equal(search.ok, false);
      if (!search.ok) assert.equal(search.error, INVALID_REGEX);
    }
    assert.doesNotThrow(() => compileSearch("(", "regex"));
    const kept = filterLogs([entry(), entry({ id: "log_02", level: "INFO" })], {
      levels: ["ERROR", "INFO"],
      services: null,
      traceId: null,
      search: compileSearch("(", "regex"),
    });
    assert.equal(kept.length, 2);
  });

  it("correlates a trace across services and counts the rest of the stream", () => {
    const services = correlatedServices(rows, "tr_db9011");
    for (const service of ["edge", "gateway", "cache", "api", "db"]) {
      assert.ok(services.includes(service), service);
    }
    assert.deepEqual(correlatedServices(rows, "tr_91ab70"), ["edge", "api"]);
    const traced = filterLogs(rows, {
      levels: [...LEVELS],
      services: null,
      traceId: "tr_db9011",
      search: compileSearch("", "text"),
    });
    assert.ok(traced.every((row) => row.traceId === "tr_db9011"));
    const counts = countByLevel(rows);
    assert.ok(counts.DEBUG > 0);
    assert.ok(counts.INFO > 0);
    assert.ok(counts.WARN > 0);
    assert.ok(counts.ERROR > 0);
    assert.equal(
      counts.DEBUG + counts.INFO + counts.WARN + counts.ERROR,
      rows.length,
    );
  });
});

describe("playback", () => {
  it("opens on a paused snapshot whether or not motion is reduced", () => {
    for (const reduced of [false, true]) {
      const state = initialPlayback(20, reduced);
      assert.equal(state.visible, SNAPSHOT_LINES);
      assert.equal(state.playing, false);
      assert.equal(state.speed, 1);
    }
    assert.equal(initialPlayback(3).visible, 3);
    assert.equal(initialPlayback(0).visible, 0);
  });

  it("steps, bursts, and clamps at the end of the script", () => {
    const start = initialPlayback(12);
    const stepped = stepPlayback(start, 12, STEP_LINES);
    assert.equal(stepped.visible, SNAPSHOT_LINES + 1);
    assert.equal(stepped.playing, false);
    const burst = stepPlayback(
      { ...initialPlayback(20), playing: true },
      20,
      BURST_LINES,
    );
    assert.equal(burst.visible, SNAPSHOT_LINES + BURST_LINES);
    assert.equal(burst.playing, false);
    assert.equal(reveal(11, 5, 12), 12);
    assert.equal(stepPlayback(start, 12, 100).visible, 12);
  });

  it("plays live, pauses, and finishes in one step when motion is reduced", () => {
    const start = initialPlayback(12);
    const playing = playStep(start, 12, false);
    assert.equal(playing.playing, true);
    assert.equal(playing.visible, SNAPSHOT_LINES);
    assert.equal(playStep(playing, 12, false).playing, false);
    const reduced = playStep(start, 12, true);
    assert.equal(reduced.playing, false);
    assert.equal(reduced.visible, 12);
    const done = playStep(reduced, 12, false);
    assert.equal(done.playing, false);
    assert.equal(done.visible, 12);
  });

  it("maps speed to an interval and reset returns to the snapshot", () => {
    assert.equal(intervalMs(0.5), 1600);
    assert.equal(intervalMs(1), 800);
    assert.equal(intervalMs(2), 400);
    const tuned = setSpeed(initialPlayback(20), 2);
    assert.equal(tuned.speed, 2);
    const reset = resetPlayback(20);
    assert.deepEqual(reset, initialPlayback(20));
  });
});

describe("presets", () => {
  it("builds three deterministic multi-service scripts", () => {
    assert.deepEqual(
      PRESETS.map((preset) => preset.label),
      ["Normal traffic", "Retry storm", "DB timeout cascade"],
    );
    for (const preset of PRESETS) {
      assert.ok(preset.entries.length >= 16, preset.id);
      const services = new Set(preset.entries.map((row) => row.service));
      assert.ok(services.size >= 3, preset.id);
      const ids = preset.entries.map((row) => row.id);
      assert.equal(new Set(ids).size, ids.length);
      assert.equal(ids[0], "log_01");
      let previous = 0;
      for (const row of preset.entries) {
        assert.ok(LEVELS.includes(row.level));
        assert.equal(typeof row.traceId, "string");
        assert.ok(row.traceId.length > 0);
        assert.equal(typeof row.message, "string");
        assert.equal(typeof row.fields, "object");
        const time = Date.parse(row.ts);
        assert.ok(time >= previous);
        previous = time;
      }
    }
    const again = presetById("retry-storm");
    assert.deepEqual(again.entries, presetById("retry-storm").entries);
  });

  it("shares traces across services and keeps normal traffic healthy", () => {
    const normal = presetById("normal").entries;
    assert.equal(normal[0]?.message, "accepted GET /blog/welcome-to-my-blog");
    assert.ok(correlatedServices(normal, "tr_4f8a1c").length >= 4);
    assert.equal(
      normal.some((row) => row.level === "ERROR"),
      false,
    );
    const storm = presetById("retry-storm").entries;
    assert.ok(storm.filter((row) => row.level === "WARN").length >= 5);
    assert.ok(storm.some((row) => row.message === "retry budget exhausted"));
    assert.ok(correlatedServices(storm, "tr_77aa02").includes("worker"));
    const db = presetById("db-timeout").entries;
    assert.ok(db.some((row) => row.message === "query timeout"));
    assert.ok(db.some((row) => row.message === "served 504"));
  });
});
