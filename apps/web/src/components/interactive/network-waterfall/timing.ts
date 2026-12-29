export const PHASES = [
  "queued",
  "dns",
  "tcp",
  "tls",
  "ttfb",
  "download",
] as const;

export type PhaseName = (typeof PHASES)[number];

export const PHASE_LABEL: Record<PhaseName, string> = {
  queued: "Queued",
  dns: "DNS",
  tcp: "TCP",
  tls: "TLS",
  ttfb: "TTFB",
  download: "Download",
};

/** DevTools-like phase colors that stay readable on light and dark paper. */
export const PHASE_COLOR: Record<PhaseName, string> = {
  queued: "#8d877f",
  dns: "#c4554a",
  tcp: "#d08a2c",
  tls: "#c6a15a",
  ttfb: "#5c7ea8",
  download: "#3f8f6b",
};

export type ResourceType = "doc" | "font" | "image" | "script" | "other";
export type ResourceFilter = "all" | ResourceType;
export type Priority = "Highest" | "High" | "Medium" | "Low";
export type Protocol = "h3" | "h2";
export type ThrottleId = "fiber" | "fast-4g" | "slow-3g";

export interface PhaseTimings {
  queued: number;
  dns: number;
  tcp: number;
  tls: number;
  ttfb: number;
  download: number;
}

export interface HeaderField {
  name: string;
  value: string;
}

export interface WaterfallRequest {
  id: string;
  name: string;
  url: string;
  status: number;
  statusText: string;
  protocol: Protocol;
  priority: Priority;
  type: ResourceType;
  transferBytes: number;
  decodedBytes: number;
  initiator: string;
  /** Parent request. This request starts once that response begins. */
  dependsOn?: string;
  /** Milliseconds after the parent response starts before this one is queued. */
  discoverDelay: number;
  contentType: string;
  cache: string;
  requestHeaders: readonly HeaderField[];
  responseHeaders: readonly HeaderField[];
  /** Fiber baseline. Throttle profiles scale these. */
  timings: PhaseTimings;
}

export interface ThrottleProfile {
  id: ThrottleId;
  label: string;
  /** dns, tcp, tls, and ttfb. */
  latency: number;
  /** download, the bandwidth-bound phase. */
  bandwidth: number;
  /** queued wait under contention. */
  queue: number;
}

export const THROTTLES: Record<ThrottleId, ThrottleProfile> = {
  fiber: { id: "fiber", label: "Fiber", latency: 1, bandwidth: 1, queue: 1 },
  "fast-4g": {
    id: "fast-4g",
    label: "Fast 4G",
    latency: 4,
    bandwidth: 6,
    queue: 2,
  },
  "slow-3g": {
    id: "slow-3g",
    label: "Slow 3G",
    latency: 12,
    bandwidth: 28,
    queue: 3,
  },
};

export interface ScheduledRequest extends WaterfallRequest {
  scaled: PhaseTimings;
  start: number;
  end: number;
}

export interface TimeWindow {
  start: number;
  end: number;
}

export interface Milestone {
  id: "fcp" | "lcp" | "dcl" | "load";
  label: string;
  time: number;
}

/** Initial congestion window the slow-start callout marks, in bytes. */
export const FIRST_RTT_BYTES = 14_600;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function phaseTotal(timings: PhaseTimings): number {
  return (
    timings.queued +
    timings.dns +
    timings.tcp +
    timings.tls +
    timings.ttfb +
    timings.download
  );
}

export function scalePhases(
  timings: PhaseTimings,
  throttle: ThrottleProfile,
): PhaseTimings {
  return {
    queued: timings.queued * throttle.queue,
    dns: timings.dns * throttle.latency,
    tcp: timings.tcp * throttle.latency,
    tls: timings.tls * throttle.latency,
    ttfb: timings.ttfb * throttle.latency,
    download: timings.download * throttle.bandwidth,
  };
}

export function responseStart(row: ScheduledRequest): number {
  return (
    row.start +
    row.scaled.queued +
    row.scaled.dns +
    row.scaled.tcp +
    row.scaled.tls +
    row.scaled.ttfb
  );
}

export interface PhaseSpan {
  phase: PhaseName;
  label: string;
  duration: number;
  start: number;
  end: number;
}

export function phaseBreakdown(row: ScheduledRequest): PhaseSpan[] {
  let cursor = row.start;
  return PHASES.map((phase) => {
    const duration = row.scaled[phase];
    const start = cursor;
    cursor += duration;
    return {
      phase,
      label: PHASE_LABEL[phase],
      duration,
      start,
      end: cursor,
    };
  });
}

export function scheduleRequests(
  requests: readonly WaterfallRequest[],
  throttle: ThrottleProfile,
): ScheduledRequest[] {
  const byId = new Map<string, ScheduledRequest>();
  const scheduled: ScheduledRequest[] = [];

  for (const request of requests) {
    const scaled = scalePhases(request.timings, throttle);
    let start = 0;
    if (request.dependsOn) {
      const parent = byId.get(request.dependsOn);
      if (!parent) {
        throw new Error(
          `Missing initiator "${request.dependsOn}" for "${request.id}". Parents must be listed first.`,
        );
      }
      start = responseStart(parent) + request.discoverDelay;
    }
    const row: ScheduledRequest = {
      ...request,
      scaled,
      start,
      end: start + phaseTotal(scaled),
    };
    byId.set(request.id, row);
    scheduled.push(row);
  }

  return scheduled;
}

/** Requests in flight at `timestamp`. The end is exclusive. */
export function activeRequestsAt(
  rows: readonly ScheduledRequest[],
  timestamp: number,
): ScheduledRequest[] {
  return rows.filter((row) => timestamp >= row.start && timestamp < row.end);
}

export function bytesTransferredAt(
  rows: readonly ScheduledRequest[],
  timestamp: number,
): number {
  let total = 0;
  for (const row of rows) {
    const downloadStart = responseStart(row);
    if (timestamp <= downloadStart) continue;
    if (row.scaled.download <= 0 || timestamp >= row.end) {
      total += row.transferBytes;
      continue;
    }
    const done = (timestamp - downloadStart) / row.scaled.download;
    total += row.transferBytes * done;
  }
  return total;
}

export function filterRequests<T extends { type: ResourceType }>(
  rows: readonly T[],
  filter: ResourceFilter,
): T[] {
  if (filter === "all") return [...rows];
  return rows.filter((row) => row.type === filter);
}

export function spanEnd(rows: readonly ScheduledRequest[]): number {
  let end = 0;
  for (const row of rows) {
    if (row.end > end) end = row.end;
  }
  return end;
}

export function clampWindow(
  window: TimeWindow,
  span: number,
  minWidth: number,
): TimeWindow {
  const safeSpan = Math.max(span, 0);
  const floor = Math.min(Math.max(minWidth, 0), safeSpan || 0);
  const width = clamp(window.end - window.start, floor, safeSpan || floor);
  const maxStart = Math.max(0, (safeSpan || width) - width);
  const start = clamp(window.start, 0, maxStart);
  return { start, end: start + width };
}

export function panWindow(
  window: TimeWindow,
  deltaMs: number,
  span: number,
  minWidth: number,
): TimeWindow {
  return clampWindow(
    { start: window.start + deltaMs, end: window.end + deltaMs },
    span,
    minWidth,
  );
}

/** `factor` > 1 zooms in. `anchorRatio` is 0–1 across the current window. */
export function zoomWindow(
  window: TimeWindow,
  factor: number,
  anchorRatio: number,
  span: number,
  minWidth: number,
): TimeWindow {
  const width = Math.max(window.end - window.start, 0);
  const safeFactor = factor > 0 ? factor : 1;
  const safeSpan = Math.max(span, 0);
  const floor = Math.min(Math.max(minWidth, 0), safeSpan || 0);
  const next = clamp(width / safeFactor, floor, safeSpan || floor);
  const ratio = clamp(anchorRatio, 0, 1);
  const anchor = window.start + width * ratio;
  const start = anchor - next * ratio;
  return clampWindow({ start, end: start + next }, span, minWidth);
}

export function milestones(rows: readonly ScheduledRequest[]): Milestone[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const css = byId.get("css");
  const hero = byId.get("hero");
  const doc = byId.get("document");
  if (!css || !hero || !doc) return [];

  const fcp = css.end;
  const dcl = Math.max(doc.end, css.end) + 12;
  const lcp = hero.end;
  const blockingIds = [
    "document",
    "css",
    "geist",
    "fraunces",
    "hero",
    "favicon-svg",
  ];
  let load = dcl;
  for (const id of blockingIds) {
    const row = byId.get(id);
    if (row && row.end > load) load = row.end;
  }

  return [
    { id: "fcp", label: "FCP", time: fcp },
    { id: "dcl", label: "DCL", time: dcl },
    { id: "lcp", label: "LCP", time: lcp },
    { id: "load", label: "Load", time: load },
  ];
}

/** When the first 14.6 KB of the document has arrived. */
export function firstRoundTripTime(doc: ScheduledRequest): number {
  const downloadStart = responseStart(doc);
  if (doc.transferBytes <= 0 || doc.scaled.download <= 0) return downloadStart;
  const fraction = Math.min(1, FIRST_RTT_BYTES / doc.transferBytes);
  return downloadStart + doc.scaled.download * fraction;
}

export function clampTooltip(
  anchorX: number,
  anchorY: number,
  tipWidth: number,
  tipHeight: number,
  boundsWidth: number,
  boundsHeight: number,
  margin = 8,
): { x: number; y: number } {
  let x = anchorX + 14;
  let y = anchorY + 16;
  if (x + tipWidth + margin > boundsWidth) x = anchorX - tipWidth - 14;
  if (y + tipHeight + margin > boundsHeight) y = anchorY - tipHeight - 12;
  const maxX = Math.max(margin, boundsWidth - tipWidth - margin);
  const maxY = Math.max(margin, boundsHeight - tipHeight - margin);
  return {
    x: clamp(x, margin, maxX),
    y: clamp(y, margin, maxY),
  };
}
