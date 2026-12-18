import type { FieldValue, LogEntry } from "./types.ts";

export type LogView = "structured" | "json" | "logfmt";

export function toRecord(entry: LogEntry) {
  return {
    id: entry.id,
    ts: entry.ts,
    level: entry.level,
    service: entry.service,
    traceId: entry.traceId,
    message: entry.message,
    fields: entry.fields,
  };
}

export function formatEntryJson(entry: LogEntry, pretty = false): string {
  return JSON.stringify(toRecord(entry), null, pretty ? 2 : undefined);
}

export function formatNdjson(entries: readonly LogEntry[]): string {
  return entries.map((entry) => formatEntryJson(entry)).join("\n");
}

export function formatClock(ts: string): string {
  const match = /T(\d{2}:\d{2}:\d{2}\.\d{3})/.exec(ts);
  return match?.[1] ?? ts;
}

function safeKey(key: string): string {
  const cleaned = key.replace(/[^A-Za-z0-9_]/g, "_");
  if (!cleaned || /^[0-9]/.test(cleaned)) return `field_${cleaned}`;
  return cleaned;
}

function encodeValue(value: FieldValue): string {
  if (value === null) return "null";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "null";
  }
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value === "") return '""';
  if (/[\s"=\\]/.test(value)) return JSON.stringify(value);
  return value;
}

/** `ts=… level=error service=… trace=… msg=…` plus sorted fields. */
export function formatLogfmt(entry: LogEntry): string {
  const parts = [
    `ts=${encodeValue(entry.ts)}`,
    `level=${entry.level.toLowerCase()}`,
    `service=${encodeValue(entry.service)}`,
    `trace=${encodeValue(entry.traceId)}`,
    `msg=${encodeValue(entry.message)}`,
  ];
  for (const key of Object.keys(entry.fields).sort()) {
    const value = entry.fields[key];
    if (value === undefined) continue;
    parts.push(`${safeKey(key)}=${encodeValue(value)}`);
  }
  return parts.join(" ");
}

export function formatLine(
  entry: LogEntry,
  view: Exclude<LogView, "structured">,
): string {
  return view === "json" ? formatEntryJson(entry) : formatLogfmt(entry);
}
