import type { Level, LogEntry } from "./types.ts";

export const INVALID_REGEX = "Invalid regular expression";

export type SearchMode = "text" | "regex";

export type CompiledSearch =
  | { ok: true; test: (entry: LogEntry) => boolean }
  | { ok: false; error: typeof INVALID_REGEX };

export interface FilterCriteria {
  levels: readonly Level[];
  /** `null` keeps every service. An empty list keeps none. */
  services: readonly string[] | null;
  traceId: string | null;
  search: CompiledSearch;
}

const SLASHED = /^\/([\s\S]+)\/([a-z]*)$/;

export function entryHaystack(entry: LogEntry): string {
  const fields = Object.entries(entry.fields)
    .map(([key, value]) => `${key}=${value === null ? "null" : String(value)}`)
    .join(" ");
  return [
    entry.id,
    entry.ts,
    entry.level,
    entry.service,
    entry.traceId,
    entry.message,
    fields,
  ].join(" ");
}

function compileRegex(source: string, flags: string): CompiledSearch {
  if (!/^[gimsuy]*$/.test(flags)) {
    return { ok: false, error: INVALID_REGEX };
  }
  try {
    const expression = new RegExp(source, flags.replaceAll("g", ""));
    return {
      ok: true,
      test: (entry) => expression.test(entryHaystack(entry)),
    };
  } catch {
    return { ok: false, error: INVALID_REGEX };
  }
}

/**
 * Text mode is a case-insensitive substring. Regex mode compiles the box,
 * and `/pattern/flags` unwraps a slash-delimited pattern. An invalid pattern
 * is reported and does not throw.
 */
export function compileSearch(input: string, mode: SearchMode): CompiledSearch {
  const trimmed = input.trim();
  if (!trimmed) return { ok: true, test: () => true };
  if (mode === "text") {
    const needle = trimmed.toLowerCase();
    return {
      ok: true,
      test: (entry) => entryHaystack(entry).toLowerCase().includes(needle),
    };
  }
  const slashed = SLASHED.exec(trimmed);
  if (slashed) {
    return compileRegex(slashed[1] ?? "", slashed[2] ?? "");
  }
  return compileRegex(trimmed, "");
}

export function matchesSearch(
  entry: LogEntry,
  search: CompiledSearch,
): boolean {
  if (!search.ok) return true;
  return search.test(entry);
}

export function filterLogs(
  entries: readonly LogEntry[],
  criteria: FilterCriteria,
): LogEntry[] {
  const levels = new Set(criteria.levels);
  const services = criteria.services ? new Set(criteria.services) : null;
  return entries.filter((entry) => {
    if (!levels.has(entry.level)) return false;
    if (services && !services.has(entry.service)) return false;
    if (criteria.traceId && entry.traceId !== criteria.traceId) return false;
    return matchesSearch(entry, criteria.search);
  });
}

export function countByLevel(
  entries: readonly LogEntry[],
): Record<Level, number> {
  const counts: Record<Level, number> = {
    DEBUG: 0,
    INFO: 0,
    WARN: 0,
    ERROR: 0,
  };
  for (const entry of entries) counts[entry.level] += 1;
  return counts;
}

export function uniqueServices(entries: readonly LogEntry[]): string[] {
  const seen: string[] = [];
  for (const entry of entries) {
    if (!seen.includes(entry.service)) seen.push(entry.service);
  }
  return seen;
}

export function countByService(
  entries: readonly LogEntry[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const entry of entries) {
    counts[entry.service] = (counts[entry.service] ?? 0) + 1;
  }
  return counts;
}

/** Services that logged this trace, in the order they first appear. */
export function correlatedServices(
  entries: readonly LogEntry[],
  traceId: string,
): string[] {
  return uniqueServices(entries.filter((entry) => entry.traceId === traceId));
}
