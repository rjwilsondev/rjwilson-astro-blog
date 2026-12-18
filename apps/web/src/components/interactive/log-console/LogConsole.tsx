import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import {
  compileSearch,
  correlatedServices,
  countByLevel,
  countByService,
  filterLogs,
  uniqueServices,
} from "./filter.ts";
import { formatClock, formatEntryJson, formatLine } from "./format.ts";
import {
  BURST_LINES,
  initialPlayback,
  intervalMs,
  playStep,
  resetPlayback,
  reveal,
  SPEEDS,
  stepPlayback,
  STEP_LINES,
  type Playback,
  type Speed,
} from "./playback.ts";
import { PRESETS, presetById } from "./presets.ts";
import { LEVELS, type Level, type LogEntry, type PresetId } from "./types.ts";

const VIEWS = [
  { id: "structured", label: "Structured" },
  { id: "json", label: "JSON" },
  { id: "logfmt", label: "logfmt" },
] as const;

type ViewId = (typeof VIEWS)[number]["id"];

const LEVEL_CLASS: Record<Level, string> = {
  DEBUG: "text-muted",
  INFO: "text-ink",
  WARN: "text-[#8a5a12] dark:text-[#e2b15a]",
  ERROR: "text-accent",
};

const LEVEL_DOT: Record<Level, string> = {
  DEBUG: "bg-muted",
  INFO: "bg-[#5c7ea8]",
  WARN: "bg-[#c48a2a]",
  ERROR: "bg-accent",
};

function chipClass(active: boolean): string {
  return [
    "rounded-md border px-2 py-1 font-mono text-[11px] tracking-wide",
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
    "disabled:cursor-not-allowed disabled:opacity-40",
    active
      ? "border-ink bg-ink text-paper"
      : "border-muted/40 text-ink hover:border-ink/60",
  ].join(" ");
}

function playbackOf(visible: number, playing: boolean, speed: Speed): Playback {
  return { visible, playing, speed };
}

export default function LogConsole() {
  const opening = initialPlayback(presetById("normal").entries.length);
  const [presetId, setPresetId] = createSignal<PresetId>("normal");
  const [visible, setVisible] = createSignal(opening.visible);
  const [playing, setPlaying] = createSignal(opening.playing);
  const [speed, setSpeed] = createSignal<Speed>(opening.speed);
  const [levels, setLevels] = createSignal<Level[]>([...LEVELS]);
  const [servicesOn, setServicesOn] = createSignal<string[]>(
    uniqueServices(presetById("normal").entries),
  );
  const [query, setQuery] = createSignal("");
  const [regexMode, setRegexMode] = createSignal(false);
  const [traceId, setTraceId] = createSignal<string | null>(null);
  const [view, setView] = createSignal<ViewId>("structured");
  const [expandedId, setExpandedId] = createSignal<string | null>(null);
  const [copiedId, setCopiedId] = createSignal<string | null>(null);
  const [following, setFollowing] = createSignal(true);
  const [reducedMotion, setReducedMotion] = createSignal(false);

  let stream: HTMLDivElement | undefined;
  let ignoreScroll = false;

  const preset = createMemo(() => presetById(presetId()));
  const entries = createMemo(() => preset().entries);
  const compiled = createMemo(() =>
    compileSearch(query(), regexMode() ? "regex" : "text"),
  );
  const searchError = createMemo(() => {
    const result = compiled();
    return result.ok ? null : result.error;
  });
  const buffer = createMemo(() => entries().slice(0, visible()));
  const search = compiled;
  const basis = createMemo(() =>
    filterLogs(buffer(), {
      levels: LEVELS,
      services: null,
      traceId: traceId(),
      search: search(),
    }),
  );
  const levelCounts = createMemo(() => countByLevel(basis()));
  const serviceCounts = createMemo(() => countByService(basis()));
  const services = createMemo(() => uniqueServices(entries()));
  const filtered = createMemo(() =>
    filterLogs(buffer(), {
      levels: levels(),
      services: servicesOn(),
      traceId: traceId(),
      search: search(),
    }),
  );
  const atEnd = createMemo(() => visible() >= entries().length);
  const traceServices = createMemo(() => {
    const id = traceId();
    return id ? correlatedServices(entries(), id) : [];
  });

  function applyPlayback(next: Playback) {
    setVisible(next.visible);
    setPlaying(next.playing);
    setSpeed(next.speed);
  }

  function currentPlayback(): Playback {
    return playbackOf(visible(), playing(), speed());
  }

  function choosePreset(id: PresetId) {
    const next = presetById(id);
    setPresetId(id);
    applyPlayback(resetPlayback(next.entries.length));
    setLevels([...LEVELS]);
    setServicesOn(uniqueServices(next.entries));
    setTraceId(null);
    setExpandedId(null);
    setCopiedId(null);
    setFollowing(true);
    if (stream) {
      ignoreScroll = true;
      stream.scrollTop = 0;
      ignoreScroll = false;
    }
  }

  function toggleLevel(level: Level) {
    setLevels((current) =>
      current.includes(level)
        ? current.filter((item) => item !== level)
        : [...current, level],
    );
  }

  function toggleService(service: string) {
    setServicesOn((current) =>
      current.includes(service)
        ? current.filter((item) => item !== service)
        : [...current, service],
    );
  }

  function togglePlay() {
    applyPlayback(
      playStep(currentPlayback(), entries().length, reducedMotion()),
    );
  }

  function step(amount: number) {
    applyPlayback(stepPlayback(currentPlayback(), entries().length, amount));
  }

  function reset() {
    applyPlayback(resetPlayback(entries().length));
    setExpandedId(null);
    setFollowing(true);
    if (stream) {
      ignoreScroll = true;
      stream.scrollTop = 0;
      ignoreScroll = false;
    }
  }

  function selectTrace(id: string) {
    setTraceId((current) => (current === id ? null : id));
  }

  function toggleExpanded(id: string) {
    setExpandedId((current) => (current === id ? null : id));
  }

  async function copyEntry(entry: LogEntry) {
    try {
      await navigator.clipboard.writeText(formatEntryJson(entry, true));
      setCopiedId(entry.id);
    } catch {
      setCopiedId(null);
    }
  }

  function atBottom(): boolean {
    if (!stream) return true;
    return stream.scrollHeight - stream.scrollTop - stream.clientHeight <= 48;
  }

  function onStreamScroll() {
    if (ignoreScroll) return;
    setFollowing(atBottom());
  }

  function jumpToLatest() {
    if (!stream) return;
    ignoreScroll = true;
    stream.scrollTop = stream.scrollHeight;
    ignoreScroll = false;
    setFollowing(true);
  }

  createEffect(() => {
    if (!playing()) return;
    const ms = intervalMs(speed());
    const timer = setInterval(() => {
      const total = entries().length;
      const next = reveal(visible(), STEP_LINES, total);
      if (next === visible()) {
        setPlaying(false);
        return;
      }
      setVisible(next);
      if (next >= total) setPlaying(false);
    }, ms);
    onCleanup(() => clearInterval(timer));
  });

  let seen = visible();
  createEffect(() => {
    const count = visible();
    const grew = count > seen;
    const shrunk = count < seen;
    seen = count;
    if (!stream) return;
    if (shrunk) {
      ignoreScroll = true;
      stream.scrollTop = 0;
      ignoreScroll = false;
      setFollowing(true);
      return;
    }
    if (grew && following()) {
      ignoreScroll = true;
      stream.scrollTop = stream.scrollHeight;
      ignoreScroll = false;
    }
  });

  onMount(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReducedMotion(media.matches);
    apply();
    media.addEventListener("change", apply);
    setFollowing(atBottom());
    onCleanup(() => media.removeEventListener("change", apply));
  });

  const status = createMemo(() => {
    const loaded = `${filtered().length} shown · ${buffer().length} loaded · ${entries().length} in scenario`;
    if (playing()) return `${loaded} · streaming`;
    if (atEnd()) return `${loaded} · end of scenario`;
    return `${loaded} · paused`;
  });

  return (
    <div
      data-log-console
      data-preset={presetId()}
      data-playing={playing() ? "true" : "false"}
      data-motion={reducedMotion() ? "static" : "live"}
      class="relative mt-6 rounded-md border border-muted/30 bg-paper text-ink"
    >
      <div class="flex flex-wrap items-end justify-between gap-3 border-b border-muted/20 px-3 py-3">
        <div>
          <div class="font-serif text-2xl leading-none">Logs</div>
          <div class="mt-1 max-w-md font-mono text-[11px] text-muted">
            {preset().label} · {preset().detail}
          </div>
        </div>
        <div class="font-mono text-[11px] text-muted tabular-nums">
          {entries().length} lines · {services().length} services
        </div>
      </div>

      <div class="flex flex-col gap-3 px-3 py-3">
        <div class="flex flex-wrap gap-1" role="group" aria-label="Scenario">
          <For each={PRESETS}>
            {(item) => (
              <button
                type="button"
                class={chipClass(presetId() === item.id)}
                aria-pressed={presetId() === item.id}
                onClick={() => choosePreset(item.id)}
              >
                {item.label}
              </button>
            )}
          </For>
        </div>

        <div
          class="flex flex-wrap items-center gap-2"
          role="toolbar"
          aria-label="Playback"
        >
          <button
            type="button"
            class={chipClass(playing())}
            aria-pressed={playing()}
            disabled={atEnd() && !playing()}
            onClick={togglePlay}
          >
            {playing() ? "Pause" : "Play"}
          </button>
          <button
            type="button"
            class={chipClass(false)}
            onClick={() => step(STEP_LINES)}
          >
            Step +1
          </button>
          <button
            type="button"
            class={chipClass(false)}
            onClick={() => step(BURST_LINES)}
          >
            Burst +5
          </button>
          <div class="flex gap-1" role="group" aria-label="Speed">
            <For each={SPEEDS}>
              {(value) => (
                <button
                  type="button"
                  class={chipClass(speed() === value)}
                  aria-pressed={speed() === value}
                  onClick={() => setSpeed(value)}
                >
                  {value}x
                </button>
              )}
            </For>
          </div>
          <button type="button" class={chipClass(false)} onClick={reset}>
            Reset
          </button>
        </div>

        <div class="flex flex-wrap gap-1" role="group" aria-label="Level">
          <For each={LEVELS}>
            {(level) => (
              <button
                type="button"
                class={chipClass(levels().includes(level))}
                aria-pressed={levels().includes(level)}
                onClick={() => toggleLevel(level)}
              >
                <span
                  class={`mr-1 inline-block size-1.5 rounded-full align-middle ${LEVEL_DOT[level]}`}
                  aria-hidden="true"
                />
                <span
                  class={levels().includes(level) ? "" : LEVEL_CLASS[level]}
                >
                  {level}
                </span>
                <span class="opacity-70"> {levelCounts()[level]}</span>
              </button>
            )}
          </For>
        </div>

        <div class="flex flex-wrap gap-1" role="group" aria-label="Service">
          <button
            type="button"
            class={chipClass(servicesOn().length === services().length)}
            aria-pressed={servicesOn().length === services().length}
            onClick={() => setServicesOn(services())}
          >
            All
          </button>
          <For each={services()}>
            {(service) => (
              <button
                type="button"
                class={chipClass(servicesOn().includes(service))}
                aria-pressed={servicesOn().includes(service)}
                onClick={() => toggleService(service)}
              >
                {service}
                <span class="opacity-70"> {serviceCounts()[service] ?? 0}</span>
              </button>
            )}
          </For>
        </div>

        <div class="flex flex-col gap-1">
          <div class="flex flex-wrap items-center gap-2">
            <label class="min-w-0 flex-1" for="log-search">
              <span class="sr-only">Search logs</span>
              <input
                id="log-search"
                value={query()}
                placeholder={
                  regexMode()
                    ? "/pattern/ or pattern"
                    : "Search message, service, trace"
                }
                spellcheck={false}
                autocapitalize="off"
                autocomplete="off"
                aria-invalid={searchError() ? "true" : "false"}
                aria-describedby={
                  searchError() ? "log-search-error" : undefined
                }
                class="w-full rounded-md border border-muted/40 bg-paper px-2 py-1 font-mono text-[11px] text-ink placeholder:text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-invalid:border-accent"
                onInput={(event) => setQuery(event.currentTarget.value)}
              />
            </label>
            <button
              type="button"
              class={chipClass(regexMode())}
              aria-pressed={regexMode()}
              onClick={() => setRegexMode((current) => !current)}
            >
              Regex
            </button>
          </div>
          <Show when={searchError()}>
            {(message) => (
              <p
                id="log-search-error"
                role="alert"
                class="font-mono text-[11px] text-accent"
              >
                {message()}
              </p>
            )}
          </Show>
        </div>

        <Show when={traceId()}>
          {(id) => (
            <div class="flex flex-wrap items-center gap-2 rounded-md border border-accent/40 bg-accent/5 px-2 py-1.5">
              <span class="font-mono text-[11px] text-ink">
                Trace {id()} · {traceServices().join(", ")}
              </span>
              <button
                type="button"
                class={chipClass(false)}
                onClick={() => setTraceId(null)}
              >
                Clear
              </button>
            </div>
          )}
        </Show>

        <div class="flex flex-wrap gap-1" role="group" aria-label="Format">
          <For each={VIEWS}>
            {(item) => (
              <button
                type="button"
                class={chipClass(view() === item.id)}
                aria-pressed={view() === item.id}
                onClick={() => setView(item.id)}
              >
                {item.label}
              </button>
            )}
          </For>
        </div>

        <div class="relative">
          <div
            ref={stream}
            data-stream
            class="h-64 overflow-auto rounded-md border border-muted/20 sm:h-72"
            onScroll={onStreamScroll}
            aria-label="Log stream"
          >
            <Show
              when={filtered().length > 0}
              fallback={
                <div class="px-3 py-6 text-center font-mono text-xs text-muted">
                  No log lines match these filters.
                </div>
              }
            >
              <For each={filtered()}>
                {(row) => (
                  <LogRow
                    entry={row}
                    view={view()}
                    expanded={expandedId() === row.id}
                    traced={traceId() === row.traceId}
                    copied={copiedId() === row.id}
                    onToggle={() => toggleExpanded(row.id)}
                    onTrace={() => selectTrace(row.traceId)}
                    onCopy={() => void copyEntry(row)}
                  />
                )}
              </For>
            </Show>
          </div>
          <Show when={!following()}>
            <button
              type="button"
              class={`${chipClass(true)} absolute right-2 bottom-2 shadow-md`}
              onClick={jumpToLatest}
            >
              Jump to latest
            </button>
          </Show>
        </div>

        <div
          class="font-mono text-[11px] text-muted tabular-nums"
          aria-live="polite"
          data-status
        >
          {status()}
        </div>
      </div>
    </div>
  );
}

function LogRow(props: {
  entry: LogEntry;
  view: ViewId;
  expanded: boolean;
  traced: boolean;
  copied: boolean;
  onToggle: () => void;
  onTrace: () => void;
  onCopy: () => void;
}) {
  const entry = () => props.entry;
  const line = () =>
    props.view === "structured"
      ? entry().message
      : formatLine(entry(), props.view);
  return (
    <article
      class="border-b border-muted/15"
      classList={{
        "bg-accent/5": entry().level === "ERROR",
        "bg-muted/10": props.expanded,
        "border-l-2 border-l-accent": props.traced,
      }}
    >
      <div class="flex items-start gap-2 px-2 py-1.5">
        <button
          type="button"
          class="min-w-0 flex-1 rounded-sm text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          aria-expanded={props.expanded}
          aria-controls={`log-inspector-${entry().id}`}
          onClick={() => props.onToggle()}
        >
          <Show
            when={props.view === "structured"}
            fallback={
              <span class="block font-mono text-[11px] break-all whitespace-pre-wrap text-ink">
                {line()}
              </span>
            }
          >
            <span class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span class="font-mono text-[10px] text-muted tabular-nums">
                {formatClock(entry().ts)}
              </span>
              <span
                class={`font-mono text-[10px] font-medium ${LEVEL_CLASS[entry().level]}`}
              >
                {entry().level}
              </span>
              <span class="font-mono text-[10px] text-ink/80">
                {entry().service}
              </span>
              <span class="w-full font-mono text-[11px] break-words text-ink sm:w-auto sm:min-w-0 sm:flex-1">
                {entry().message}
              </span>
            </span>
          </Show>
        </button>
        <button
          type="button"
          class="shrink-0 rounded border border-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-muted hover:border-ink/60 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-paper"
          aria-pressed={props.traced}
          aria-label={`Filter trace ${entry().traceId}`}
          onClick={() => props.onTrace()}
        >
          {entry().traceId}
        </button>
      </div>
      <Show when={props.expanded}>
        <div
          id={`log-inspector-${entry().id}`}
          class="mx-2 mb-2 rounded-md border border-muted/25 bg-muted/5 p-2"
        >
          <div class="mb-2 flex items-center justify-between gap-2">
            <div class="font-mono text-[10px] text-muted">{entry().id}</div>
            <button
              type="button"
              class={chipClass(props.copied)}
              onClick={() => props.onCopy()}
            >
              {props.copied ? "Copied" : "Copy JSON"}
            </button>
          </div>
          <dl class="grid grid-cols-1 gap-x-3 gap-y-1 sm:grid-cols-2">
            <For each={Object.entries(entry().fields)}>
              {(pair) => (
                <div class="flex min-w-0 gap-2 font-mono text-[10px]">
                  <dt class="shrink-0 text-muted">{pair[0]}</dt>
                  <dd class="min-w-0 break-all text-ink">
                    {pair[1] === null ? "null" : String(pair[1])}
                  </dd>
                </div>
              )}
            </For>
          </dl>
          <pre class="mt-2 overflow-x-auto font-mono text-[10px] break-all whitespace-pre-wrap text-ink">
            {formatEntryJson(entry(), true)}
          </pre>
        </div>
      </Show>
    </article>
  );
}
