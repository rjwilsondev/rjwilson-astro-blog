export type ScrollSpan = {
  /** Document Y of the target's top edge, in pixels. */
  top: number;
  /** Target height in pixels. */
  height: number;
  /** Viewport height in pixels. */
  viewport: number;
};

export type ScrollFraction = {
  /**
   * `0` when the target's top meets the viewport top.
   * `1` when the target's bottom meets the viewport bottom.
   * `null` when the target fits in the viewport and there is nothing to track.
   */
  value: number | null;
  /** `0`–`100`, for `aria-valuenow`. `0` when `value` is null. */
  percent: number;
};

/**
 * How far `scrollY` is through a target.
 * The track starts at the target's top and ends when its bottom
 * reaches the bottom of the viewport, so a tall hero above the
 * article does not count as reading progress.
 */
export function scrollProgress(
  scrollY: number,
  span: ScrollSpan,
): ScrollFraction {
  const { top, height, viewport } = span;
  if (![scrollY, top, height, viewport].every(Number.isFinite)) {
    return { value: null, percent: 0 };
  }

  const distance = height - viewport;
  if (distance <= 0) return { value: null, percent: 0 };

  const value = clamp((scrollY - top) / distance, 0, 1);
  return { value, percent: Math.round(value * 100) };
}

/**
 * Stroke offset for a progress ring.
 * `0` progress leaves the ring empty. `1` closes it.
 */
export function ringOffset(progress: number, circumference: number): number {
  if (!Number.isFinite(progress) || !Number.isFinite(circumference)) {
    return circumference;
  }
  if (circumference <= 0) return 0;
  return circumference * (1 - clamp(progress, 0, 1));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
