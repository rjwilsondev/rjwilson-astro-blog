/**
 * Client state for the reaction bar.
 * Kinds match `reactionKindSchema` in `@rjwilson/shared`.
 */
export const reactionKinds = ["like", "love", "celebrate", "insight"] as const;

export type ReactionKind = (typeof reactionKinds)[number];

export interface ReactionChoice {
  kind: ReactionKind;
  label: string;
  emoji: string;
}

export const reactionChoices: readonly ReactionChoice[] = [
  { kind: "like", label: "Like", emoji: "👍" },
  { kind: "love", label: "Love", emoji: "❤️" },
  { kind: "celebrate", label: "Celebrate", emoji: "🎉" },
  { kind: "insight", label: "Insight", emoji: "💡" },
];

export interface ReactionBarState {
  counts: Record<ReactionKind, number>;
  active: ReactionKind[];
}

export interface ReactionButtonView {
  kind: ReactionKind;
  label: string;
  emoji: string;
  count: number;
  pressed: boolean;
  ariaLabel: string;
}

export function emptyReactionBarState(): ReactionBarState {
  return {
    counts: { like: 0, love: 0, celebrate: 0, insight: 0 },
    active: [],
  };
}

/**
 * Blank or invalid bases disable the bar instead of calling a guessed host.
 * The value is an origin (`https://api.rjwilson.dev`), matching PUBLIC_API_BASE_URL.
 */
export function reactionsApiBase(
  value: string | undefined | null,
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function isReactionKind(value: string): value is ReactionKind {
  return (reactionKinds as readonly string[]).includes(value);
}

export function reactionBarStateFromResponse(
  body: unknown,
): ReactionBarState | null {
  if (!body || typeof body !== "object") return null;
  const record = body as { counts?: unknown; active?: unknown };
  if (!Array.isArray(record.counts) || !Array.isArray(record.active)) {
    return null;
  }
  const state = emptyReactionBarState();
  for (const row of record.counts) {
    if (!row || typeof row !== "object") return null;
    const kind = (row as { kind?: unknown }).kind;
    const count = (row as { count?: unknown }).count;
    if (
      typeof kind !== "string" ||
      !isReactionKind(kind) ||
      typeof count !== "number" ||
      !Number.isInteger(count) ||
      count < 0
    ) {
      return null;
    }
    state.counts[kind] = count;
  }
  const active: ReactionKind[] = [];
  for (const kind of record.active) {
    if (typeof kind !== "string" || !isReactionKind(kind)) return null;
    if (!active.includes(kind)) active.push(kind);
  }
  state.active = reactionKinds.filter((kind) => active.includes(kind));
  return state;
}

/**
 * Flip one kind. The previous state is left untouched so a failed request
 * can render it again.
 */
export function applyOptimisticToggle(
  state: ReactionBarState,
  kind: ReactionKind,
): ReactionBarState {
  const active = new Set(state.active);
  const counts = { ...state.counts };
  if (active.has(kind)) {
    active.delete(kind);
    counts[kind] = Math.max(0, counts[kind] - 1);
  } else {
    active.add(kind);
    counts[kind] += 1;
  }
  return {
    counts,
    active: reactionKinds.filter((item) => active.has(item)),
  };
}

export function reactionButtonViews(
  state: ReactionBarState,
): ReactionButtonView[] {
  return reactionChoices.map((choice) => {
    const count = state.counts[choice.kind];
    const pressed = state.active.includes(choice.kind);
    return {
      kind: choice.kind,
      label: choice.label,
      emoji: choice.emoji,
      count,
      pressed,
      ariaLabel: `${choice.label}, ${count}`,
    };
  });
}
