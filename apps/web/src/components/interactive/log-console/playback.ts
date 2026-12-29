export const SPEEDS = [0.5, 1, 2] as const;

export type Speed = (typeof SPEEDS)[number];

/** Lines drawn before anyone presses Play. */
export const SNAPSHOT_LINES = 8;

export const STEP_LINES = 1;

export const BURST_LINES = 5;

const BASE_INTERVAL_MS = 800;

export interface Playback {
  visible: number;
  playing: boolean;
  speed: Speed;
}

export function snapshotCount(total: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.min(SNAPSHOT_LINES, Math.floor(total));
}

export function reveal(visible: number, amount: number, total: number): number {
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  const current = Math.min(safeTotal, Math.max(0, Math.floor(visible)));
  const step = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
  return Math.min(safeTotal, current + step);
}

export function intervalMs(speed: Speed): number {
  return BASE_INTERVAL_MS / speed;
}

/**
 * Opens on a paused snapshot. Reduced motion does not autoplay either;
 * Play is what advances the stream, and it does so in one step.
 */
export function initialPlayback(
  total: number,
  reducedMotion = false,
): Playback {
  void reducedMotion;
  return {
    visible: snapshotCount(total),
    playing: false,
    speed: 1,
  };
}

export function playStep(
  state: Playback,
  total: number,
  reducedMotion: boolean,
): Playback {
  if (state.playing) return { ...state, playing: false };
  if (state.visible >= total) return { ...state, playing: false };
  if (reducedMotion) {
    return {
      ...state,
      visible: Math.max(0, Math.floor(total)),
      playing: false,
    };
  }
  return { ...state, playing: true };
}

/** Step and Burst pause the live stream so the new lines stay put. */
export function stepPlayback(
  state: Playback,
  total: number,
  amount: number,
): Playback {
  return {
    ...state,
    playing: false,
    visible: reveal(state.visible, amount, total),
  };
}

export function setSpeed(state: Playback, speed: Speed): Playback {
  return { ...state, speed };
}

export function resetPlayback(total: number): Playback {
  return initialPlayback(total);
}
