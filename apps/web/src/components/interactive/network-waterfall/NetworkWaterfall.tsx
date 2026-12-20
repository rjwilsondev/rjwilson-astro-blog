import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { REQUESTS } from "./dataset.ts";
import {
  formatBytes,
  formatCount,
  formatMs,
  formatProtocol,
} from "./format.ts";
import {
  activeRequestsAt,
  bytesTransferredAt,
  clamp,
  clampTooltip,
  filterRequests,
  firstRoundTripTime,
  milestones,
  panWindow,
  PHASE_COLOR,
  PHASES,
  phaseBreakdown,
  phaseTotal,
  scheduleRequests,
  spanEnd,
  THROTTLES,
  zoomWindow,
  type Milestone,
  type PhaseName,
  type ResourceFilter,
  type ResourceType,
  type ScheduledRequest,
  type ThrottleId,
  type TimeWindow,
} from "./timing.ts";

const FILTERS: readonly {
  id: "all" | "doc" | "font" | "image" | "script";
  label: string;
}[] = [
  { id: "all", label: "All" },
  { id: "doc", label: "Doc" },
  { id: "font", label: "Font" },
  { id: "image", label: "Image" },
  { id: "script", label: "Script" },
];

const TYPE_COLOR: Record<ResourceType, string> = {
  doc: "#a61c1c",
  font: "#7a5ea8",
  image: "#3f8f6b",
  script: "#c48a2a",
  other: "#8d877f",
};

const TIP_WIDTH = 292;
const TIP_HEIGHT = 292;

const WATERFALL_CSS = [
  ...PHASES.map((phase) => `.wf-${phase}{background:${PHASE_COLOR[phase]}}`),
  ...Object.entries(TYPE_COLOR).map(
    ([type, color]) => `.wf-${type}{background:${color}}`,
  ),
].join("");

const initialRows = scheduleRequests(REQUESTS, THROTTLES.fiber);
const initialSpan = Math.max(spanEnd(initialRows), 1);

function chipClass(active: boolean): string {
  return [
    "rounded-md border px-2 py-1 font-mono text-[11px] tracking-wide",
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
    active
      ? "border-ink bg-ink text-paper"
      : "border-muted/40 text-ink hover:border-ink/60",
  ].join(" ");
}

function percentIn(time: number, window: TimeWindow): number {
  const width = window.end - window.start;
  if (width <= 0) return 0;
  return Math.round(((time - window.start) / width) * 10000) / 100;
}

export default function NetworkWaterfall() {
  const [throttle, setThrottle] = createSignal<ThrottleId>("fiber");
  const [filter, setFilter] = createSignal<ResourceFilter>("all");
  const [scrub, setScrub] = createSignal<number | null>(null);
  const [replaying, setReplaying] = createSignal(false);
  const [pinned, setPinned] = createSignal<string | null>(null);
  const [hoverId, setHoverId] = createSignal<string | null>(null);
  const [focusId, setFocusId] = createSignal<string | null>(null);
  const [anchor, setAnchor] = createSignal({ x: 16, y: 16 });
  const [timeWindow, setTimeWindow] = createSignal<TimeWindow>({
    start: 0,
    end: initialSpan,
  });

  let root: HTMLDivElement | undefined;
  let chart: HTMLDivElement | undefined;
  let frame = 0;

  const scheduled = createMemo(() =>
    scheduleRequests(REQUESTS, THROTTLES[throttle()]),
  );
  const totalSpan = createMemo(() => Math.max(spanEnd(scheduled()), 1));
  const visible = createMemo(() => filterRequests(scheduled(), filter()));
  const minWindow = () => Math.min(40, totalSpan());
  const pinnedRow = createMemo(
    () => scheduled().find((row) => row.id === pinned()) ?? null,
  );
  const tipId = createMemo(() => (pinned() ? null : (hoverId() ?? focusId())));
  const tipRow = createMemo(
    () => visible().find((row) => row.id === tipId()) ?? null,
  );
  const marks = createMemo(() => milestones(scheduled()));
  const roundTrip = createMemo(() => {
    const doc = scheduled().find((row) => row.id === "document");
    return doc ? firstRoundTripTime(doc) : null;
  });
  const counts = createMemo(() => {
    const rows = scheduled();
    const count = (type: ResourceType) =>
      rows.filter((row) => row.type === type).length;
    return {
      all: rows.length,
      doc: count("doc"),
      font: count("font"),
      image: count("image"),
      script: count("script"),
    };
  });
  const readout = createMemo(() => {
    const time = scrub();
    if (time === null) return "Drag the ruler to inspect in-flight requests";
    const active = activeRequestsAt(scheduled(), time);
    const bytes = bytesTransferredAt(scheduled(), time);
    return `At ${formatMs(time)} · ${formatCount(active.length, "active request")} · ${formatBytes(bytes)} transferred`;
  });
  const summary = createMemo(() => {
    const rows = scheduled();
    const transferred = rows.reduce((sum, row) => sum + row.transferBytes, 0);
    return {
      requests: rows.length,
      transferred,
      finish: totalSpan(),
    };
  });
  const tipStyle = createMemo(() => {
    const width = root?.clientWidth ?? TIP_WIDTH + 16;
    const height = root?.clientHeight ?? TIP_HEIGHT + 16;
    const point = anchor();
    const place = clampTooltip(
      point.x,
      point.y,
      TIP_WIDTH,
      TIP_HEIGHT,
      width,
      height,
    );
    return {
      left: `${place.x}px`,
      top: `${place.y}px`,
      width: `${TIP_WIDTH}px`,
    };
  });

  createEffect(() => {
    const id = pinned();
    if (id && !visible().some((row) => row.id === id)) setPinned(null);
  });

  function stopReplay() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    setReplaying(false);
  }

  onCleanup(stopReplay);

  function placeAt(clientX: number, clientY: number) {
    if (!root) return;
    const rect = root.getBoundingClientRect();
    setAnchor({ x: clientX - rect.left, y: clientY - rect.top });
  }

  function trackRect(): DOMRect | null {
    const track = chart?.querySelector("[data-track]");
    return track instanceof HTMLElement ? track.getBoundingClientRect() : null;
  }

  function timeFromClientX(clientX: number, box: DOMRect): number {
    const win = timeWindow();
    const ratio = box.width <= 0 ? 0 : (clientX - box.left) / box.width;
    return win.start + clamp(ratio, 0, 1) * (win.end - win.start);
  }

  function zoomBy(factor: number, anchorRatio = 0.5) {
    setTimeWindow((win) =>
      zoomWindow(win, factor, anchorRatio, totalSpan(), minWindow()),
    );
  }

  function resetZoom() {
    setTimeWindow({ start: 0, end: totalSpan() });
  }

  function chooseThrottle(id: ThrottleId) {
    stopReplay();
    setThrottle(id);
    setScrub(null);
    const span = Math.max(
      spanEnd(scheduleRequests(REQUESTS, THROTTLES[id])),
      1,
    );
    setTimeWindow({ start: 0, end: span });
  }

  function replay() {
    stopReplay();
    const span = totalSpan();
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reduced) {
      setScrub(span);
      return;
    }
    setReplaying(true);
    setScrub(0);
    const duration = Math.min(7000, Math.max(1600, span * 1.4));
    const started = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - started) / duration);
      setScrub(span * progress);
      if (progress < 1) frame = requestAnimationFrame(step);
      else setReplaying(false);
    };
    frame = requestAnimationFrame(step);
  }

  function onRowPointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    const row = event.currentTarget;
    if (!(row instanceof HTMLElement)) return;
    const id = row.dataset.requestId;
    const box = trackRect();
    if (!id || !box) return;
    const origin = timeWindow();
    const span = totalSpan();
    const zoomed = origin.end - origin.start < span - 0.5;
    const startX = event.clientX;
    let dragged = false;
    row.setPointerCapture(event.pointerId);
    const move = (pointer: PointerEvent) => {
      const dx = pointer.clientX - startX;
      if (!dragged && Math.abs(dx) < 5) return;
      dragged = true;
      setHoverId(null);
      if (zoomed) {
        const msPerPx = (origin.end - origin.start) / Math.max(box.width, 1);
        setTimeWindow(panWindow(origin, -dx * msPerPx, span, minWindow()));
      } else {
        stopReplay();
        setScrub(timeFromClientX(pointer.clientX, box));
      }
    };
    const up = () => {
      row.removeEventListener("pointermove", move);
      row.removeEventListener("pointerup", up);
      if (!dragged) setPinned(id);
    };
    row.addEventListener("pointermove", move);
    row.addEventListener("pointerup", up);
  }

  function onOverviewPointerDown(event: PointerEvent) {
    if (event.button !== 0) return;
    const overview = event.currentTarget;
    if (!(overview instanceof HTMLElement)) return;
    const rect = overview.getBoundingClientRect();
    const span = totalSpan();
    const width = timeWindow().end - timeWindow().start;
    const pointerTime =
      ((event.clientX - rect.left) / Math.max(rect.width, 1)) * span;
    let origin = timeWindow();
    if (pointerTime < origin.start || pointerTime > origin.end) {
      origin = panWindow(
        { start: pointerTime - width / 2, end: pointerTime + width / 2 },
        0,
        span,
        minWindow(),
      );
      setTimeWindow(origin);
    }
    const startX = event.clientX;
    overview.setPointerCapture(event.pointerId);
    const move = (pointer: PointerEvent) => {
      const dx = pointer.clientX - startX;
      const delta = (dx / Math.max(rect.width, 1)) * span;
      setTimeWindow(panWindow(origin, delta, span, minWindow()));
    };
    const up = () => {
      overview.removeEventListener("pointermove", move);
      overview.removeEventListener("pointerup", up);
    };
    overview.addEventListener("pointermove", move);
    overview.addEventListener("pointerup", up);
  }

  function onOverviewKeyDown(event: KeyboardEvent) {
    const win = timeWindow();
    const step = (win.end - win.start) * 0.1;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setTimeWindow(panWindow(win, -step, totalSpan(), minWindow()));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setTimeWindow(panWindow(win, step, totalSpan(), minWindow()));
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      zoomBy(1.25);
    } else if (event.key === "-") {
      event.preventDefault();
      zoomBy(1 / 1.25);
    } else if (event.key === "Home") {
      event.preventDefault();
      resetZoom();
    }
  }

  onMount(() => {
    const target = chart;
    if (!target) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const box = trackRect();
      if (!box) return;
      const ratio =
        box.width <= 0 ? 0.5 : (event.clientX - box.left) / box.width;
      const factor = event.deltaY < 0 ? 1.2 : 1 / 1.2;
      zoomBy(factor, clamp(ratio, 0, 1));
    };
    target.addEventListener("wheel", onWheel, { passive: false });
    onCleanup(() => target.removeEventListener("wheel", onWheel));
  });

  const windowStyle = () => {
    const span = totalSpan();
    const win = timeWindow();
    return {
      left: `${Math.round((win.start / span) * 10000) / 100}%`,
      width: `${Math.round(((win.end - win.start) / span) * 10000) / 100}%`,
    };
  };

  return (
    <div
      ref={root}
      data-waterfall
      class="relative mt-6 rounded-md border border-muted/30 bg-paper text-ink"
    >
      <style>{WATERFALL_CSS}</style>
      <div class="flex flex-wrap items-end justify-between gap-3 border-b border-muted/20 px-3 py-3">
        <div>
          <div class="font-serif text-2xl leading-none">Network</div>
          <div class="mt-1 font-mono text-[11px] text-muted">
            rjwilson.dev/blog/welcome-to-my-blog · {THROTTLES[throttle()].label}
          </div>
        </div>
        <div class="font-mono text-[11px] text-muted tabular-nums">
          {formatCount(summary().requests, "request")} ·{" "}
          {formatBytes(summary().transferred)} · {formatMs(summary().finish)}
        </div>
      </div>

      <div class="flex flex-col gap-3 px-3 py-3">
        <div
          class="flex flex-wrap items-center gap-2"
          role="toolbar"
          aria-label="Waterfall controls"
        >
          <div class="flex flex-wrap gap-1" role="group" aria-label="Throttle">
            <For each={Object.values(THROTTLES)}>
              {(profile) => (
                <button
                  type="button"
                  class={chipClass(throttle() === profile.id)}
                  aria-pressed={throttle() === profile.id}
                  onClick={() => chooseThrottle(profile.id)}
                >
                  {profile.label}
                </button>
              )}
            </For>
          </div>
          <div
            class="mx-1 hidden h-4 w-px bg-muted/30 sm:block"
            aria-hidden="true"
          />
          <div
            class="flex flex-wrap gap-1"
            role="group"
            aria-label="Resource type"
          >
            <For each={FILTERS}>
              {(item) => (
                <button
                  type="button"
                  class={chipClass(filter() === item.id)}
                  aria-pressed={filter() === item.id}
                  onClick={() => setFilter(item.id)}
                >
                  {item.label}
                  <span class="opacity-70"> {counts()[item.id]}</span>
                </button>
              )}
            </For>
          </div>
          <div class="ml-auto flex flex-wrap gap-1">
            <div class="flex gap-1" role="group" aria-label="Zoom">
              <button
                type="button"
                class={chipClass(false)}
                onClick={() => zoomBy(1 / 1.25)}
                aria-label="Zoom out"
              >
                −
              </button>
              <button
                type="button"
                class={chipClass(false)}
                onClick={() => zoomBy(1.25)}
                aria-label="Zoom in"
              >
                +
              </button>
              <button
                type="button"
                class={chipClass(false)}
                onClick={resetZoom}
              >
                Reset
              </button>
            </div>
            <button
              type="button"
              class={chipClass(replaying())}
              aria-pressed={replaying()}
              onClick={() => (replaying() ? stopReplay() : replay())}
            >
              {replaying() ? "Stop" : "Replay"}
            </button>
          </div>
        </div>

        <div class="flex flex-wrap gap-x-3 gap-y-1" aria-hidden="true">
          <For each={PHASES}>
            {(phase) => (
              <span class="inline-flex items-center gap-1 font-mono text-[10px] text-muted">
                <span class={`wf-${phase} inline-block size-2 rounded-sm`} />
                {phaseLabel(phase)}
              </span>
            )}
          </For>
        </div>

        <div
          class="relative h-8 cursor-grab touch-none rounded-md bg-muted/10"
          role="slider"
          tabIndex={0}
          aria-label="Visible time window"
          aria-valuemin={0}
          aria-valuemax={Math.round(totalSpan())}
          aria-valuenow={Math.round(timeWindow().start)}
          aria-valuetext={`Showing ${formatMs(timeWindow().start)} to ${formatMs(timeWindow().end)}`}
          onPointerDown={onOverviewPointerDown}
          onKeyDown={onOverviewKeyDown}
          data-overview
        >
          <For each={scheduled()}>
            {(row) => (
              <div
                class={`wf-${row.type} absolute top-2.5 h-1.5 rounded-sm`}
                style={{
                  left: `${Math.round((row.start / totalSpan()) * 10000) / 100}%`,
                  width: `${Math.max(Math.round(((row.end - row.start) / totalSpan()) * 10000) / 100, 0.6)}%`,
                  opacity: "0.85",
                }}
              />
            )}
          </For>
          <div
            class="absolute inset-y-0 rounded-sm border border-ink/70 bg-ink/15"
            style={windowStyle()}
          />
        </div>

        <div
          ref={chart}
          data-chart
          class="relative overflow-hidden rounded-md border border-muted/20"
        >
          <div class="grid grid-cols-[5.75rem_1fr] sm:grid-cols-[10.5rem_1fr]">
            <div class="border-b border-muted/20 bg-muted/5" />
            <div
              class="relative h-14 border-b border-muted/20 bg-muted/5"
              data-track
            >
              <For each={rulerTicks(timeWindow())}>
                {(tick, index) => (
                  <span
                    class="absolute top-1 font-mono text-[10px] text-muted tabular-nums"
                    classList={{
                      "-translate-x-1/2": index() > 0 && index() < 4,
                      "-translate-x-full": index() === 4,
                    }}
                    style={{ left: `${percentIn(tick, timeWindow())}%` }}
                  >
                    {formatMs(tick)}
                  </span>
                )}
              </For>
              <For each={placeMarks(marks(), timeWindow())}>
                {(mark) => (
                  <span
                    class="absolute -translate-x-1/2 font-mono text-[10px] text-accent"
                    classList={{
                      "bottom-0": mark.lane === 0,
                      "bottom-3.5": mark.lane === 1,
                    }}
                    style={{ left: `${percentIn(mark.time, timeWindow())}%` }}
                  >
                    {mark.label}
                  </span>
                )}
              </For>
              <Show when={roundTrip()}>
                {(time) => (
                  <Show when={inWindow(time(), timeWindow())}>
                    <span
                      class="absolute bottom-3 -translate-x-1/2 font-mono text-[10px] text-ink"
                      style={{ left: `${percentIn(time(), timeWindow())}%` }}
                    >
                      14.6 KB
                    </span>
                  </Show>
                )}
              </Show>
              <input
                data-scrubber
                class="absolute inset-0 z-20 h-full w-full cursor-ew-resize opacity-0"
                type="range"
                min={0}
                max={Math.round(totalSpan())}
                step={1}
                value={Math.round(scrub() ?? 0)}
                aria-label="Time scrubber"
                aria-valuetext={readout()}
                onInput={(event) => {
                  stopReplay();
                  setScrub(Number(event.currentTarget.value));
                }}
              />
              <Show
                when={scrub() !== null && inWindow(scrub() ?? 0, timeWindow())}
              >
                <span
                  class="pointer-events-none absolute top-1 z-10 size-2.5 -translate-x-1/2 rounded-full bg-accent"
                  style={{ left: `${percentIn(scrub() ?? 0, timeWindow())}%` }}
                />
              </Show>
            </div>

            <For each={visible()}>
              {(row) => (
                <div class="contents">
                  <button
                    type="button"
                    data-request-id={row.id}
                    data-label
                    class="flex min-w-0 cursor-grab items-center gap-1 overflow-hidden border-b border-muted/15 px-2 text-left font-mono text-[11px] text-ink hover:bg-muted/10 active:cursor-grabbing"
                    classList={{
                      "bg-accent/10":
                        pinned() === row.id || isActive(row, scrub()),
                      "opacity-40": dimmed(row, scrub(), replaying()),
                    }}
                    aria-pressed={pinned() === row.id}
                    onPointerDown={onRowPointerDown}
                    onMouseEnter={(event) => {
                      setHoverId(row.id);
                      placeAt(event.clientX, event.clientY);
                    }}
                    onMouseMove={(event) => {
                      setHoverId(row.id);
                      placeAt(event.clientX, event.clientY);
                    }}
                    onMouseLeave={() => setHoverId(null)}
                    onFocus={(event) => {
                      setFocusId(row.id);
                      const rect = event.currentTarget.getBoundingClientRect();
                      placeAt(rect.right, rect.top + rect.height / 2);
                    }}
                    onBlur={() => setFocusId(null)}
                    onClick={(event) => {
                      if (event.detail === 0) setPinned(row.id);
                    }}
                  >
                    <span
                      class={`wf-${row.type} inline-block size-1.5 shrink-0 rounded-full`}
                    />
                    <span class="truncate">{row.name}</span>
                  </button>
                  <div
                    data-track
                    data-request-id={row.id}
                    class="relative h-8 cursor-grab touch-pan-y border-b border-muted/15 active:cursor-grabbing"
                    classList={{ "bg-accent/10": isActive(row, scrub()) }}
                    onPointerDown={onRowPointerDown}
                    onMouseEnter={(event) => {
                      setHoverId(row.id);
                      placeAt(event.clientX, event.clientY);
                    }}
                    onMouseMove={(event) => {
                      setHoverId(row.id);
                      placeAt(event.clientX, event.clientY);
                    }}
                    onMouseLeave={() => setHoverId(null)}
                  >
                    <div
                      class="pointer-events-none absolute inset-y-2"
                      style={{
                        opacity: dimmed(row, scrub(), replaying())
                          ? "0.35"
                          : "1",
                      }}
                    >
                      <For each={phaseBreakdown(row)}>
                        {(span) => (
                          <Show
                            when={barDuration(
                              span.start,
                              span.duration,
                              replaying() ? scrub() : null,
                            )}
                          >
                            {(duration) => (
                              <span
                                class={`wf-${span.phase} absolute inset-y-0`}
                                style={{
                                  left: `${percentIn(span.start, timeWindow())}%`,
                                  width: `${percentIn(span.start + duration(), timeWindow()) - percentIn(span.start, timeWindow())}%`,
                                }}
                              />
                            )}
                          </Show>
                        )}
                      </For>
                    </div>
                  </div>
                </div>
              )}
            </For>
          </div>
          <div
            class="pointer-events-none absolute top-14 right-0 bottom-0 left-[5.75rem] sm:left-[10.5rem]"
            aria-hidden="true"
          >
            <Markers
              marks={marks()}
              window={timeWindow()}
              roundTrip={roundTrip()}
              scrub={scrub()}
            />
          </div>
          <Show when={visible().length === 0}>
            <div class="px-3 py-6 text-center font-mono text-xs text-muted">
              No requests in this filter.
            </div>
          </Show>
        </div>

        <div
          class="font-mono text-[11px] text-muted tabular-nums"
          aria-live="polite"
          data-readout
        >
          {readout()}
        </div>
        <div class="font-mono text-[11px] text-ink tabular-nums" data-summary>
          {formatCount(summary().requests, "request")} ·{" "}
          {formatBytes(summary().transferred)} transferred · finished{" "}
          {formatMs(summary().finish)}
          <span class="text-muted"> · 14.6 KB first-round-trip window</span>
        </div>
      </div>

      <Show when={tipRow()}>
        {(row) => (
          <div
            data-tooltip
            role="tooltip"
            class="pointer-events-none absolute z-30 rounded-md bg-ink p-3 text-paper shadow-lg"
            style={tipStyle()}
          >
            <Tooltip row={row()} />
          </div>
        )}
      </Show>

      <Show when={pinnedRow()}>
        {(row) => (
          <section class="border-t border-muted/25 px-3 py-3" data-pinned>
            <div class="mb-2 flex items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="truncate font-mono text-sm">{row().name}</div>
                <div class="truncate font-mono text-[11px] text-muted">
                  {row().url}
                </div>
              </div>
              <button
                type="button"
                class={chipClass(false)}
                onClick={() => setPinned(null)}
              >
                Close
              </button>
            </div>
            <Detail row={row()} />
          </section>
        )}
      </Show>
    </div>
  );
}

function rulerTicks(window: TimeWindow): number[] {
  const count = 5;
  const step = (window.end - window.start) / (count - 1);
  return Array.from(
    { length: count },
    (_, index) => window.start + step * index,
  );
}

function inWindow(time: number, window: TimeWindow): boolean {
  return time >= window.start && time <= window.end;
}

function placeMarks(
  marks: readonly Milestone[],
  window: TimeWindow,
): { label: string; time: number; lane: number }[] {
  const width = Math.max(window.end - window.start, 1);
  const sorted = marks
    .filter((mark) => inWindow(mark.time, window))
    .sort((a, b) => a.time - b.time);
  const placed: { label: string; time: number; lane: number }[] = [];
  for (const mark of sorted) {
    const previous = placed[placed.length - 1];
    if (previous && Math.abs(previous.time - mark.time) < 1) {
      previous.label = `${previous.label}/${mark.label}`;
      continue;
    }
    const crowded =
      previous !== undefined && (mark.time - previous.time) / width < 0.08;
    placed.push({
      label: mark.label,
      time: mark.time,
      lane: crowded && previous?.lane === 0 ? 1 : 0,
    });
  }
  return placed;
}

function isActive(row: ScheduledRequest, time: number | null): boolean {
  if (time === null) return false;
  return time >= row.start && time < row.end;
}

function dimmed(
  row: ScheduledRequest,
  time: number | null,
  playing: boolean,
): boolean {
  if (!playing || time === null) return false;
  return row.start > time;
}

function barDuration(
  start: number,
  duration: number,
  clipEnd: number | null,
): number | false {
  if (duration <= 0) return false;
  if (clipEnd === null) return duration;
  if (start >= clipEnd) return false;
  const visible = Math.min(duration, clipEnd - start);
  return visible > 0 ? visible : false;
}

function Markers(props: {
  marks: readonly Milestone[];
  window: TimeWindow;
  roundTrip: number | null;
  scrub: number | null;
}) {
  return (
    <>
      <For each={props.marks}>
        {(mark) => (
          <Show when={inWindow(mark.time, props.window)}>
            <span
              class="pointer-events-none absolute inset-y-0 z-0 w-px bg-accent/50"
              style={{ left: `${percentIn(mark.time, props.window)}%` }}
            />
          </Show>
        )}
      </For>
      <Show
        when={
          props.roundTrip !== null && inWindow(props.roundTrip, props.window)
        }
      >
        <span
          class="pointer-events-none absolute inset-y-0 z-0 border-l border-dashed border-ink/50"
          style={{ left: `${percentIn(props.roundTrip ?? 0, props.window)}%` }}
        />
      </Show>
      <Show
        when={props.scrub !== null && inWindow(props.scrub ?? 0, props.window)}
      >
        <span
          class="pointer-events-none absolute inset-y-0 z-10 w-px bg-accent"
          style={{ left: `${percentIn(props.scrub ?? 0, props.window)}%` }}
        />
      </Show>
    </>
  );
}

function Tooltip(props: { row: ScheduledRequest }) {
  const row = () => props.row;
  const total = () => phaseTotal(row().scaled);
  return (
    <div class="space-y-2 font-mono text-[11px] leading-snug">
      <div>
        <div class="truncate text-xs text-paper">{row().name}</div>
        <div class="truncate text-paper/70">{row().url}</div>
      </div>
      <div class="text-paper/90">
        {row().status} {row().statusText} · {formatProtocol(row().protocol)} ·{" "}
        {row().priority}
      </div>
      <div>
        {formatBytes(row().transferBytes)} transferred ·{" "}
        {formatBytes(row().decodedBytes)} decoded
      </div>
      <div>
        {formatMs(row().start)} – {formatMs(row().end)} · {formatMs(total())}
      </div>
      <div class="space-y-1">
        <For each={phaseBreakdown(row())}>
          {(span) => (
            <div class="flex items-center gap-2">
              <span
                class={`wf-${span.phase} inline-block size-2 shrink-0 rounded-sm`}
              />
              <span class="w-16 text-paper/80">{span.label}</span>
              <span class="ml-auto tabular-nums">
                {formatMs(span.duration)}
              </span>
            </div>
          )}
        </For>
      </div>
    </div>
  );
}

function Detail(props: { row: ScheduledRequest }) {
  const row = () => props.row;
  const total = () => Math.max(phaseTotal(row().scaled), 0.001);
  return (
    <div class="space-y-3 font-mono text-[11px]">
      <div class="flex h-3 overflow-hidden rounded-sm" aria-hidden="true">
        <For each={phaseBreakdown(row())}>
          {(span) => (
            <Show when={span.duration > 0}>
              <span
                class={`wf-${span.phase}`}
                style={{
                  width: `${Math.round((span.duration / total()) * 10000) / 100}%`,
                }}
              />
            </Show>
          )}
        </For>
      </div>
      <div class="grid gap-1 text-muted sm:grid-cols-2">
        <div>
          Status {row().status} {row().statusText} ·{" "}
          {formatProtocol(row().protocol)}
        </div>
        <div>Priority {row().priority}</div>
        <div>Initiator {row().initiator}</div>
        <div>Cache {row().cache}</div>
        <div>
          {formatBytes(row().transferBytes)} transferred ·{" "}
          {formatBytes(row().decodedBytes)} decoded
        </div>
        <div>Type {row().contentType}</div>
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <HeaderList title="Request headers" headers={row().requestHeaders} />
        <HeaderList title="Response headers" headers={row().responseHeaders} />
      </div>
    </div>
  );
}

function HeaderList(props: {
  title: string;
  headers: ScheduledRequest["requestHeaders"];
}) {
  return (
    <div>
      <div class="mb-1 text-ink">{props.title}</div>
      <For each={props.headers}>
        {(header) => (
          <div class="truncate text-muted">
            <span class="text-ink/80">{header.name}</span> {header.value}
          </div>
        )}
      </For>
    </div>
  );
}

function phaseLabel(phase: PhaseName): string {
  if (phase === "ttfb") return "TTFB";
  if (phase === "dns" || phase === "tcp" || phase === "tls") {
    return phase.toUpperCase();
  }
  const first = phase[0];
  if (!first) return phase;
  return first.toUpperCase() + phase.slice(1);
}
