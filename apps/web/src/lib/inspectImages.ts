import {
  LIST_PRIORITY_COUNT,
  isColumnSizes,
  measuredCoverBytes,
} from "./imageSlots.ts";

export interface ImgTag {
  html: string;
  attrs: Record<string, string>;
}

export interface SourceTag {
  attrs: Record<string, string>;
}

export interface PictureBlock {
  html: string;
  img: ImgTag;
  sources: SourceTag[];
}

export function parseImgs(html: string): ImgTag[] {
  return findTags(html, "img").map((tag) => ({
    html: tag,
    attrs: parseAttrs(tag),
  }));
}

function parseAttrs(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern =
    /([:@\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of tag.matchAll(pattern)) {
    const name = match[1];
    if (!name || name === "img" || name === "source" || name === "picture")
      continue;
    const raw = match[2] ?? match[3] ?? match[4] ?? "";
    attrs[name] = decodeEntities(raw);
  }
  return attrs;
}

function decodeEntities(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

export function parsePictures(html: string): PictureBlock[] {
  const blocks: PictureBlock[] = [];
  for (const picture of findElements(html, "picture")) {
    const imgs = parseImgs(picture);
    const img = imgs[0];
    if (!img) continue;
    const sources = findTags(picture, "source").map((source) => ({
      attrs: parseAttrs(source),
    }));
    blocks.push({ html: picture, img, sources });
  }
  return blocks;
}

/**
 * Tags and elements only. Quotes count inside a tag, so an apostrophe in
 * text ("I'm") is left alone, and markup stashed in `data-code` is skipped.
 */
function findTags(html: string, name: string): string[] {
  return scanTags(html, name).map((span) => html.slice(span.start, span.end));
}

function findElements(html: string, name: string): string[] {
  const blocks: string[] = [];
  const close = `</${name}>`;
  for (const span of scanTags(html, name)) {
    const end = elementEnd(html, span.end, close);
    blocks.push(html.slice(span.start, end));
  }
  return blocks;
}

function scanTags(
  html: string,
  name: string,
): { start: number; end: number }[] {
  const tags: { start: number; end: number }[] = [];
  const needle = `<${name}`;
  let quote: '"' | "'" | null = null;
  let inTag = false;
  let tagStart = -1;
  let record = false;
  for (let i = 0; i < html.length; i += 1) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (inTag) {
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === ">") {
        if (record) tags.push({ start: tagStart, end: i + 1 });
        inTag = false;
        record = false;
      }
      continue;
    }
    if (ch !== "<") continue;
    inTag = true;
    tagStart = i;
    const boundary = html[i + needle.length];
    record =
      html.startsWith(needle, i) &&
      (boundary === undefined || /[\s>/]/.test(boundary));
  }
  return tags;
}

function elementEnd(html: string, from: number, close: string): number {
  let quote: '"' | "'" | null = null;
  let inTag = false;
  for (let i = from; i < html.length; i += 1) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (inTag) {
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === ">") inTag = false;
      continue;
    }
    if (html.startsWith(close, i)) return i + close.length;
    if (ch === "<") inTag = true;
  }
  return html.length;
}

export function srcsetWidths(srcset: string | undefined): number[] {
  if (!srcset) return [];
  return [...srcset.matchAll(/(\d+)w\b/g)].map((match) => Number(match[1]));
}

export function styleHasLqip(style: string | undefined): boolean {
  if (!style) return false;
  let decoded = style;
  try {
    decoded = decodeURIComponent(style);
  } catch {
    decoded = style;
  }
  return (
    decoded.includes("data:image/svg+xml") && decoded.includes("feGaussianBlur")
  );
}

export function styleHasDominantColor(style: string | undefined): boolean {
  if (!style) return false;
  return (
    /background-color:#[0-9a-fA-F]{6}\b/.test(style) && !styleHasLqip(style)
  );
}

/** Cover CSS must size the box before the file has an intrinsic width. */
export function coverReservesSpace(style: string | undefined): boolean {
  if (!style) return false;
  return (
    /(?:^|;)\s*width:\s*min\(/.test(style) &&
    /aspect-ratio:\s*\d+\s*\/\s*\d+/.test(style) &&
    !/(?:^|;)\s*width:\s*auto\b/.test(style)
  );
}

export function hasDimensions(img: ImgTag): boolean {
  if (img.attrs.width && img.attrs.height) return true;
  return /aspect-ratio\s*:/.test(img.attrs.style ?? "");
}

export interface PageCheck {
  kind: "home" | "list" | "post" | "books" | "book" | "other";
  problems: string[];
}

export function classifyPage(relativePath: string): PageCheck["kind"] {
  const normalized = relativePath.replaceAll("\\", "/");
  if (normalized === "index.html") return "home";
  if (normalized === "blog/index.html") return "list";
  if (/^blog\/[^/]+\/index\.html$/.test(normalized)) return "post";
  if (normalized === "books/index.html") return "books";
  if (/^books\/[^/]+\/index\.html$/.test(normalized)) return "book";
  return "other";
}

export function checkPage(html: string, kind: PageCheck["kind"]): string[] {
  const problems: string[] = [];
  const imgs = parseImgs(html);
  const pictures = parsePictures(html);

  const high = imgs.filter((img) => img.attrs.fetchpriority === "high");
  if (high.length > 1) {
    problems.push(
      `expected at most one fetchpriority="high", found ${high.length}`,
    );
  }

  for (const img of imgs) {
    if (!hasDimensions(img)) {
      problems.push(`img missing width and height: ${img.html.slice(0, 140)}`);
    }
    if (img.attrs.loading === "lazy" && img.attrs.fetchpriority === "high") {
      problems.push("lazy image has fetchpriority=high");
    }
  }

  for (const picture of pictures) {
    const types = picture.sources.map((source) => source.attrs.type);
    if (!types.includes("image/avif") || !types.includes("image/webp")) {
      problems.push(
        `picture is missing an AVIF or WebP source (${types.join(", ")})`,
      );
    }
    for (const source of picture.sources) {
      if (
        picture.img.attrs.sizes &&
        source.attrs.sizes !== picture.img.attrs.sizes
      ) {
        problems.push("source sizes do not match the img sizes");
      }
    }
  }

  if (kind === "home") checkHome(html, problems);
  if (kind === "list") checkList(html, problems);
  if (kind === "post") checkPost(html, problems);
  if (kind === "books") checkBooks(html, problems);
  if (kind === "book") checkBook(html, problems);

  return problems;
}

function checkHome(html: string, problems: string[]): void {
  const imgs = parseImgs(html);
  if (imgs.length === 0) {
    problems.push("home page has no portrait");
    return;
  }
  const portrait = imgs.find((img) => img.attrs.sizes === "144px") ?? imgs[0];
  if (!portrait) return;
  expectWidths(portrait, [144, 288], problems, "portrait");
  if (portrait.attrs.sizes !== "144px")
    problems.push("portrait sizes should be 144px");
  if (portrait.attrs.loading === "lazy")
    problems.push("portrait should not be lazy");
  if (portrait.attrs.fetchpriority !== "high") {
    problems.push("portrait should be fetchpriority=high");
  }
  if (!styleHasLqip(portrait.attrs.style)) {
    problems.push("portrait is missing the blur placeholder");
  }
  if (imgs.filter((img) => img.attrs.fetchpriority === "high").length !== 1) {
    problems.push("home page should have exactly one fetchpriority=high");
  }
}

function checkList(html: string, problems: string[]): void {
  const imgs = parseImgs(html);
  imgs.forEach((img, index) => {
    if (index === 0) {
      if (img.attrs.loading === "lazy")
        problems.push("first card should be eager");
      if (img.attrs.fetchpriority !== "high") {
        problems.push("first card should be fetchpriority=high");
      }
      if (!styleHasLqip(img.attrs.style)) {
        problems.push("first card is missing the blur placeholder");
      }
      expectWidths(img, [400, 800, 1200], problems, "first card");
    } else if (index < LIST_PRIORITY_COUNT) {
      if (img.attrs.loading === "lazy")
        problems.push("second card should be eager");
      if (img.attrs.fetchpriority === "high") {
        problems.push("second card should not be fetchpriority=high");
      }
      if (!styleHasLqip(img.attrs.style)) {
        problems.push("second card is missing the blur placeholder");
      }
    } else {
      if (img.attrs.loading !== "lazy") {
        problems.push(`card ${index + 1} should be lazy`);
      }
      if (!styleHasDominantColor(img.attrs.style)) {
        problems.push(
          `card ${index + 1} should use a dominant-color background`,
        );
      }
      if (styleHasLqip(img.attrs.style)) {
        problems.push(`card ${index + 1} should not inline a blur placeholder`);
      }
    }
    if (img.attrs.sizes && !/^\d+px$/.test(img.attrs.sizes)) {
      problems.push(
        `card sizes should be a fixed px length, got ${img.attrs.sizes}`,
      );
    }
  });

  const eager = imgs.filter((img) => img.attrs.loading !== "lazy");
  if (eager.length > LIST_PRIORITY_COUNT + 1) {
    problems.push(
      `list page has ${eager.length} eager images; limit is ${LIST_PRIORITY_COUNT + 1}`,
    );
  }
}

function checkPost(html: string, problems: string[]): void {
  const articleAt = html.indexOf('<article class="post');
  const before = articleAt === -1 ? html : html.slice(0, articleAt);
  const article = articleAt === -1 ? "" : html.slice(articleAt);
  const covers = parseImgs(before);
  const body = parseImgs(article);

  if (covers.length === 0) {
    problems.push("post page has no cover image before the article");
  }

  for (const cover of covers) {
    if (cover.attrs.loading === "lazy")
      problems.push("cover should not be lazy");
    if (cover.attrs.fetchpriority !== "high") {
      problems.push("cover should be fetchpriority=high");
    }
    if (!isColumnSizes(cover.attrs.sizes)) {
      problems.push("cover sizes should match the article column");
    }
    expectWidths(cover, [400, 800, 1200, 1600], problems, "cover");
    if (!styleHasLqip(cover.attrs.style)) {
      problems.push("cover is missing the blur placeholder");
    }
    if (!coverReservesSpace(cover.attrs.style)) {
      problems.push(
        "cover must reserve its box with a definite width and aspect-ratio",
      );
    }
  }

  for (const img of body) {
    if (img.attrs.loading !== "lazy")
      problems.push("post body image should be lazy");
    if (img.attrs.fetchpriority === "high") {
      problems.push("post body image should not be fetchpriority=high");
    }
    if (!isColumnSizes(img.attrs.sizes)) {
      problems.push("post body image should use the column sizes");
    }
    expectWidths(img, [400, 800, 1200], problems, "body image");
    if (!styleHasDominantColor(img.attrs.style)) {
      problems.push("post body image should use a dominant-color background");
    }
    if (!/aspect-ratio:\s*\d+\s*\/\s*\d+/.test(img.attrs.style ?? "")) {
      problems.push("post body image should set an aspect-ratio");
    }
  }
}

function reservedBookBox(
  style: string | undefined,
  definiteWidth: RegExp,
): boolean {
  if (!style) return false;
  return (
    definiteWidth.test(style) && /aspect-ratio:\s*\d+\s*\/\s*\d+/.test(style)
  );
}

function checkBooks(html: string, problems: string[]): void {
  const imgs = parseImgs(html);
  imgs.forEach((img, index) => {
    if (!reservedBookBox(img.attrs.style, /(?:^|;)\s*width:\s*96px\b/)) {
      problems.push(
        "book thumbnail must reserve its box with a definite width and aspect-ratio",
      );
    }
    if (img.attrs.sizes !== "96px") {
      problems.push(
        `book thumbnail sizes should be 96px, got ${img.attrs.sizes}`,
      );
    }
    expectWidths(img, [96, 192], problems, "book thumbnail");
    if (index === 0) {
      if (img.attrs.loading === "lazy")
        problems.push("first book cover should be eager");
      if (img.attrs.fetchpriority !== "high") {
        problems.push("first book cover should be fetchpriority=high");
      }
      if (!styleHasLqip(img.attrs.style)) {
        problems.push("first book cover is missing the blur placeholder");
      }
    } else if (index < LIST_PRIORITY_COUNT) {
      if (img.attrs.loading === "lazy")
        problems.push("second book cover should be eager");
      if (!styleHasLqip(img.attrs.style)) {
        problems.push("second book cover is missing the blur placeholder");
      }
    } else {
      if (img.attrs.loading !== "lazy") {
        problems.push(`book cover ${index + 1} should be lazy`);
      }
      if (!styleHasDominantColor(img.attrs.style)) {
        problems.push(
          `book cover ${index + 1} should use a dominant-color background`,
        );
      }
    }
  });
}

function checkBook(html: string, problems: string[]): void {
  const imgs = parseImgs(html);
  if (imgs.length === 0) return;
  for (const cover of imgs) {
    if (
      !reservedBookBox(
        cover.attrs.style,
        /(?:^|;)\s*width:\s*min\(100%,\s*200px\)/,
      )
    ) {
      problems.push(
        "book cover must reserve its box with a definite width and aspect-ratio",
      );
    }
    if (cover.attrs.sizes !== "200px") {
      problems.push(
        `book cover sizes should be 200px, got ${cover.attrs.sizes}`,
      );
    }
    if (cover.attrs.loading === "lazy")
      problems.push("book cover should not be lazy");
    if (cover.attrs.fetchpriority !== "high") {
      problems.push("book cover should be fetchpriority=high");
    }
    if (!styleHasLqip(cover.attrs.style)) {
      problems.push("book cover is missing the blur placeholder");
    }
    expectWidths(cover, [200, 400], problems, "book cover");
  }
}

function expectWidths(
  img: ImgTag,
  widths: number[],
  problems: string[],
  label: string,
): void {
  const actual = srcsetWidths(img.attrs.srcset);
  for (const width of widths) {
    if (!actual.includes(width)) {
      problems.push(
        `${label} srcset is missing ${width}w (has ${actual.join(", ")})`,
      );
    }
  }
  const tooWide = actual.filter((width) => width > Math.max(...widths));
  if (tooWide.length > 0) {
    problems.push(
      `${label} srcset includes widths above the slot: ${tooWide.join(", ")}`,
    );
  }
}

export interface SrcsetFile {
  url: string;
  width: number;
}

export function srcsetFiles(srcset: string | undefined): SrcsetFile[] {
  if (!srcset) return [];
  const files: SrcsetFile[] = [];
  for (const part of srcset.split(",")) {
    const [url, descriptor] = part.trim().split(/\s+/);
    const width = Number(descriptor?.replace(/w$/, ""));
    if (url && Number.isFinite(width)) files.push({ url, width });
  }
  return files;
}

export function coverByteProblems(
  pictures: PictureBlock[],
  fileSize: (url: string) => number | undefined,
): string[] {
  const problems: string[] = [];
  const cover = pictures.find(
    (picture) =>
      isColumnSizes(picture.img.attrs.sizes) &&
      picture.img.attrs.fetchpriority === "high",
  );
  if (!cover) return problems;

  for (const source of cover.sources) {
    const format =
      source.attrs.type === "image/avif"
        ? "avif"
        : source.attrs.type === "image/webp"
          ? "webp"
          : undefined;
    if (!format) continue;
    for (const file of srcsetFiles(source.attrs.srcset)) {
      const limit =
        measuredCoverBytes[file.width as keyof typeof measuredCoverBytes];
      if (!limit) continue;
      const size = fileSize(file.url);
      if (size === undefined) {
        problems.push(`missing built file for ${file.url}`);
        continue;
      }
      const ceiling = limit[format];
      if (size > ceiling) {
        problems.push(
          `${format} ${file.width}w is ${size} bytes, above the measured ${ceiling} bytes`,
        );
      }
    }
  }
  return problems;
}
