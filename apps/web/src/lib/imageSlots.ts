/**
 * Responsive image slots, taken from the layout classes.
 *
 * Post body images live next to the post or in `src/img/`. Markdown and MDX
 * both go through `postBodyImagePlugin`, which applies the `body` slot.
 *
 * `image.layout` stays unset. Astro's `constrained` layout writes
 * `sizes="(min-width: <source width>px) <source width>px, 100vw"`, which
 * follows the file (1920px for the swan cover) instead of the article column.
 * Components pass `widths` and `sizes` themselves, with `layout="none"`.
 */

/** First N list cards are above the fold. Only index 0 is `fetchpriority="high"`. */
export const LIST_PRIORITY_COUNT = 2;

/** Card thumbnails are `h-72` (288px) tall. Width follows the image aspect. */
export const CARD_IMAGE_HEIGHT = 288;

/** Post covers keep their own aspect ratio and stop growing at this height. */
export const COVER_MAX_HEIGHT_PX = 600;

/** Book list covers are 96 CSS px wide. Detail covers stop at 200px. */
export const BOOK_THUMB_WIDTH = 96;
export const BOOK_COVER_WIDTH = 200;

/**
 * Column width below `lg`: `px-3` on each side, so `100vw - 24px`.
 * From `lg` up, a post with no table of contents is `lg:max-w-3xl` (768px).
 * A post with a table of contents fills `md:max-w-4xl` (896px) and gives
 * 12.5rem to the sidebar plus a 2.5rem gap, which leaves 656px.
 */
export const COLUMN_SIZES = "(min-width: 1024px) 768px, calc(100vw - 24px)";
export const TOC_COLUMN_SIZES = "(min-width: 1024px) 656px, calc(100vw - 24px)";

export function columnSizes(hasToc: boolean): string {
  return hasToc ? TOC_COLUMN_SIZES : COLUMN_SIZES;
}

/** True when the post source has an h2 or h3, which is when the TOC renders. */
export function sourceHasToc(source: string): boolean {
  return /^#{2,3}\s+\S/m.test(source);
}

export function isColumnSizes(sizes: string | undefined): boolean {
  return sizes === COLUMN_SIZES || sizes === TOC_COLUMN_SIZES;
}

export const IMAGE_FORMATS = ["avif", "webp"] as const;

export type ImageSlot =
  "portrait" | "cover" | "card" | "body" | "book" | "bookCover";

export interface SlotConfig {
  widths: readonly number[];
  /** Omitted for the card slot; that width depends on the image aspect. */
  sizes?: string;
}

export const imageSlots: Record<ImageSlot, SlotConfig> = {
  portrait: {
    widths: [144, 288],
    sizes: "144px",
  },
  cover: {
    widths: [400, 800, 1200, 1600],
    sizes: COLUMN_SIZES,
  },
  card: {
    widths: [400, 800, 1200],
  },
  body: {
    widths: [400, 800, 1200],
    sizes: COLUMN_SIZES,
  },
  book: {
    widths: [96, 192],
    sizes: `${BOOK_THUMB_WIDTH}px`,
  },
  bookCover: {
    widths: [200, 400],
    sizes: `${BOOK_COVER_WIDTH}px`,
  },
};

/**
 * Sharp measurements from the image HLD (WebP quality 80, AVIF quality 50).
 * Built files at these widths must stay within these byte counts.
 */
export const measuredCoverBytes = {
  800: { avif: 21_890, webp: 41_678 },
  1200: { avif: 47_085, webp: 90_680 },
} as const;

export function cardSizes(width: number, height: number): string {
  if (width <= 0 || height <= 0) {
    throw new RangeError("cardSizes needs a positive image width and height");
  }
  return `${Math.round(CARD_IMAGE_HEIGHT * (width / height))}px`;
}

function assertPositiveSize(
  width: number,
  height: number,
  label: string,
): void {
  if (width <= 0 || height <= 0) {
    throw new RangeError(`${label} needs a positive image width and height`);
  }
}

/**
 * Reserve the cover box before the file has an intrinsic size.
 *
 * `width: auto; height: auto` leaves both axes indefinite. The width and
 * height attributes then do not produce a used size, so the image is 0×0
 * until the file loads and the article jumps. A definite width, capped so
 * the used height stays at most 600px, keeps the photo's aspect ratio and
 * still lets the box shrink when that cap binds.
 */
export function coverSizeStyle(width: number, height: number): string {
  assertPositiveSize(width, height, "coverSizeStyle");
  return (
    `width:min(100%,calc(${COVER_MAX_HEIGHT_PX}px * ${width} / ${height}))` +
    `;max-width:100%;height:auto;max-height:${COVER_MAX_HEIGHT_PX}px` +
    `;aspect-ratio:${width} / ${height}`
  );
}

/**
 * Keep the card box on the source aspect ratio before and after the file loads.
 * Height stays 288px. Width follows that ratio, and shrinks on a narrow card.
 */
export function cardSizeStyle(width: number, height: number): string {
  assertPositiveSize(width, height, "cardSizeStyle");
  return (
    `width:min(100%,calc(${CARD_IMAGE_HEIGHT}px * ${width} / ${height}))` +
    `;max-width:100%;height:auto;aspect-ratio:${width} / ${height}`
  );
}

/** Reserve a list thumbnail before the file has an intrinsic size. */
export function bookThumbStyle(width: number, height: number): string {
  assertPositiveSize(width, height, "bookThumbStyle");
  return (
    `width:${BOOK_THUMB_WIDTH}px;height:auto;` +
    `aspect-ratio:${width} / ${height}`
  );
}

/** Reserve a review-page cover. Width stays definite so the box cannot collapse. */
export function bookCoverStyle(width: number, height: number): string {
  assertPositiveSize(width, height, "bookCoverStyle");
  return (
    `width:min(100%,${BOOK_COVER_WIDTH}px);height:auto;` +
    `aspect-ratio:${width} / ${height}`
  );
}

export function slotSizes(
  slot: ImageSlot,
  image: { width: number; height: number },
): string {
  if (slot === "card") return cardSizes(image.width, image.height);
  const sizes = imageSlots[slot].sizes;
  if (!sizes) throw new Error(`Slot ${slot} has no sizes`);
  return sizes;
}

export function listImagePriority(index: number): {
  priority: boolean;
  highPriority: boolean;
} {
  return {
    priority: index < LIST_PRIORITY_COUNT,
    highPriority: index === 0,
  };
}
