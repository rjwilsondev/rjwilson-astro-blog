/** Average prose speed used by the common "min read" estimate. */
export const DEFAULT_WORDS_PER_MINUTE = 200;

export type ReadingTimeOptions = {
  /** Defaults to {@link DEFAULT_WORDS_PER_MINUTE}. */
  wordsPerMinute?: number;
  /**
   * Count fenced code and `<pre>` blocks as words.
   * Off by default: those blocks are scanned, not read like prose.
   */
  includeCode?: boolean;
  /**
   * Seconds added for the first image, then one second less per image,
   * down to `imageSecondsFloor`. `0` (the default) ignores images.
   */
  imageSeconds?: number;
  /** Lowest per-image cost once `imageSeconds` is enabled. Defaults to 3. */
  imageSecondsFloor?: number;
  /**
   * Replace the word counter. Receives prose with markup removed.
   * Use this for languages that are not split on spaces.
   */
  countWords?: (text: string) => number;
};

export type ReadingTime = {
  words: number;
  images: number;
  /** Unrounded estimate, in seconds. */
  seconds: number;
  /** Whole minutes. At least 1 when there is anything to read. */
  minutes: number;
  /** For example, "4 min read". */
  label: string;
  /** ISO 8601 duration for schema.org `timeRequired`, such as `PT4M`. */
  duration: string;
};

const fencedCode = /^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[^\n]*$/gm;
const imagePattern = /!\[[^\]]*]\([^)\n]*\)|!\[[^\]]*]\[[^\]]*]|<img\b[^>]*>/gi;

/** "4 min read". `0` stays "0 min read" so callers can decide to hide it. */
export function formatReadingTime(minutes: number): string {
  const whole = Math.max(0, Math.round(minutes));
  return `${whole} min read`;
}

/** ISO 8601 duration rounded to whole minutes. */
export function readingTimeDuration(minutes: number): string {
  return `PT${Math.max(0, Math.round(minutes))}M`;
}

/** Estimate how long `source` takes to read. Accepts Markdown or HTML. */
export function readingTime(
  source: string,
  options: ReadingTimeOptions = {},
): ReadingTime {
  const wordsPerMinute = options.wordsPerMinute ?? DEFAULT_WORDS_PER_MINUTE;
  assertPositive("wordsPerMinute", wordsPerMinute);

  const imageSeconds = options.imageSeconds ?? 0;
  const imageSecondsFloor = options.imageSecondsFloor ?? 3;
  assertNonNegative("imageSeconds", imageSeconds);
  assertNonNegative("imageSecondsFloor", imageSecondsFloor);

  const prepared = prepareSource(source, options.includeCode ?? false);
  const images = countMatches(prepared, imagePattern);
  const text = readableText(prepared);
  const words = options.countWords
    ? options.countWords(text)
    : countWords(text);
  if (!Number.isFinite(words) || words < 0) {
    throw new RangeError("countWords must return a non-negative finite number");
  }

  const seconds =
    (words / wordsPerMinute) * 60 +
    imageReadingSeconds(images, imageSeconds, imageSecondsFloor);
  const minutes = seconds <= 0 ? 0 : Math.max(1, Math.round(seconds / 60));

  return {
    words,
    images,
    seconds,
    minutes,
    label: formatReadingTime(minutes),
    duration: readingTimeDuration(minutes),
  };
}

function prepareSource(source: string, includeCode: boolean): string {
  let text = source.replace(/\r\n?/g, "\n");
  text = text
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ");
  if (!includeCode) {
    fencedCode.lastIndex = 0;
    text = text
      .replace(fencedCode, " ")
      .replace(/<pre\b[^>]*>[\s\S]*?<\/pre>/gi, " ");
  }
  return text;
}

function readableText(source: string): string {
  imagePattern.lastIndex = 0;
  const decoded = decodeEntities(
    source
      .replace(imagePattern, " ")
      .replace(/\[([^\]]*)]\([^)\n]*\)/g, "$1")
      .replace(/\[([^\]]*)]\[[^\]]*]/g, "$1")
      .replace(/<[^>]+>/g, " "),
  );

  return decoded
    .replace(/^ {0,3}#{1,6}[ \t]+/gm, "")
    .replace(/^ {0,3}>[ \t]?/gm, "")
    .replace(/(\*\*|__)([\s\S]*?)\1/g, "$2")
    .replace(/(?<![\p{L}\p{N}])[*_]([^*_\n]+)[*_](?![\p{L}\p{N}])/gu, "$1")
    .replace(/~~([^~\n]+)~~/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1");
}

function countWords(text: string): number {
  let count = 0;
  for (const token of text.split(/\s+/)) {
    const cleaned = token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    if (cleaned) count += 1;
  }
  return count;
}

function imageReadingSeconds(
  count: number,
  first: number,
  floor: number,
): number {
  if (count <= 0 || first <= 0) return 0;
  const minimum = Math.min(floor, first);
  let total = 0;
  for (let index = 0; index < count; index += 1) {
    total += Math.max(minimum, first - index);
  }
  return total;
}

function countMatches(source: string, pattern: RegExp): number {
  pattern.lastIndex = 0;
  return source.match(pattern)?.length ?? 0;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function assertPositive(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive finite number`);
  }
}

function assertNonNegative(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative finite number`);
  }
}
