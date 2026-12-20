import sharp from "sharp";
import type { ImageMetadata } from "astro";

/** Longest edge of the tiny image wrapped by the blur SVG. */
export const LQIP_EDGE = 16;

const TINY_WEBP_QUALITY = 20;

export interface ImagePlaceholder {
  /** SVG-wrapped blur, as a `data:image/svg+xml` URI. */
  lqip: string;
  /** `#rrggbb` from Sharp's dominant color. */
  color: string;
}

const cache = new Map<string, Promise<ImagePlaceholder>>();

export function imageFsPath(image: ImageMetadata): string {
  const filePath = (image as ImageMetadata & { fsPath?: unknown }).fsPath;
  if (typeof filePath !== "string" || filePath.length === 0) {
    throw new Error("Expected a local image with a file path");
  }
  return filePath;
}

export function placeholderForFile(
  filePath: string,
): Promise<ImagePlaceholder> {
  const existing = cache.get(filePath);
  if (existing) return existing;

  const pending = buildPlaceholder(filePath).catch((error: unknown) => {
    cache.delete(filePath);
    throw error;
  });
  cache.set(filePath, pending);
  return pending;
}

export async function placeholderForImage(
  image: ImageMetadata,
): Promise<ImagePlaceholder> {
  return placeholderForFile(imageFsPath(image));
}

/**
 * Priority images get the blur. Everything else gets the flat color.
 * The color is also under a priority image so a failed SVG still has a fill.
 */
export function placeholderStyle(
  placeholder: ImagePlaceholder,
  priority: boolean,
): string {
  if (priority) {
    return `background-color:${placeholder.color};background-image:url("${placeholder.lqip}");background-size:cover;background-position:center;background-repeat:no-repeat`;
  }
  return `background-color:${placeholder.color}`;
}

async function buildPlaceholder(filePath: string): Promise<ImagePlaceholder> {
  const [color, tiny] = await Promise.all([
    dominantColor(filePath),
    tinyWebp(filePath),
  ]);

  return {
    color,
    lqip: svgBlurDataUri(tiny.data, tiny.width, tiny.height),
  };
}

async function dominantColor(filePath: string): Promise<string> {
  const { dominant } = await sharp(filePath).stats();
  return `#${hex(dominant.r)}${hex(dominant.g)}${hex(dominant.b)}`;
}

async function tinyWebp(
  filePath: string,
): Promise<{ data: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(filePath)
    .resize({
      width: LQIP_EDGE,
      height: LQIP_EDGE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({ quality: TINY_WEBP_QUALITY })
    .toBuffer({ resolveWithObject: true });

  return { data, width: info.width, height: info.height };
}

function svgBlurDataUri(webp: Buffer, width: number, height: number): string {
  const href = `data:image/webp;base64,${webp.toString("base64")}`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">` +
    `<filter id="b" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="1"/></filter>` +
    `<image filter="url(#b)" preserveAspectRatio="none" x="0" y="0" width="100%" height="100%" href="${href}"/>` +
    `</svg>`;

  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function hex(channel: number): string {
  return Math.max(0, Math.min(255, Math.round(channel)))
    .toString(16)
    .padStart(2, "0");
}
