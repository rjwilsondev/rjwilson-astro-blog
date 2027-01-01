import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COLUMN_SIZES } from "./imageSlots.ts";
import {
  checkPage,
  classifyPage,
  coverByteProblems,
  parsePictures,
  styleHasDominantColor,
  styleHasLqip,
} from "./inspectImages.ts";

const lqip =
  'background-color:#aabbcc;background-image:url("data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg"><filter id="b"><feGaussianBlur stdDeviation="1"/></filter></svg>',
  ) +
  '")';

function img(attrs: Record<string, string>): string {
  const parts = Object.entries(attrs).map(
    ([name, value]) => `${name}="${value.replaceAll('"', "&quot;")}"`,
  );
  return `<img ${parts.join(" ")}>`;
}

function picture(imageAttrs: Record<string, string>, widths: number[]): string {
  const srcset = widths
    .map((width) => `/_astro/photo-${width}.img ${width}w`)
    .join(", ");
  const sources = ["image/avif", "image/webp"]
    .map(
      (type) =>
        `<source type="${type}" sizes="${imageAttrs.sizes}" srcset="${srcset}">`,
    )
    .join("");
  return `<picture>${sources}${img({ ...imageAttrs, srcset })}</picture>`;
}

describe("classifyPage", () => {
  it("knows the home page, the list, and a post", () => {
    assert.equal(classifyPage("index.html"), "home");
    assert.equal(classifyPage("blog/index.html"), "list");
    assert.equal(classifyPage("blog/welcome-to-my-blog/index.html"), "post");
    assert.equal(classifyPage("resume/index.html"), "other");
    assert.equal(classifyPage("books/index.html"), "books");
    assert.equal(classifyPage("books/reviewed-book/index.html"), "book");
  });
});

describe("checkPage", () => {
  it("accepts a home portrait with one high-priority blur", () => {
    const html = picture(
      {
        alt: "Ryan",
        width: "399",
        height: "378",
        sizes: "144px",
        loading: "eager",
        fetchpriority: "high",
        style: lqip,
      },
      [144, 288],
    );
    assert.deepEqual(checkPage(html, "home"), []);
  });

  it("accepts two eager cards and a lazy color card", () => {
    const eager = (high: boolean) =>
      picture(
        {
          alt: "swan",
          width: "1920",
          height: "1525",
          sizes: "363px",
          loading: "eager",
          fetchpriority: high ? "high" : "auto",
          style: lqip,
        },
        [400, 800, 1200],
      );
    const lazy = picture(
      {
        alt: "swan",
        width: "1920",
        height: "1525",
        sizes: "363px",
        loading: "lazy",
        decoding: "async",
        style: "background-color:#c8d8d8",
      },
      [400, 800, 1200],
    );
    assert.deepEqual(checkPage(eager(true) + eager(false) + lazy, "list"), []);
    assert.equal(styleHasLqip(lqip), true);
    assert.equal(styleHasDominantColor("background-color:#c8d8d8"), true);
    assert.equal(styleHasDominantColor(lqip), false);
  });

  it("rejects a second high-priority image and a lazy one that is high", () => {
    const html =
      img({
        width: "10",
        height: "10",
        loading: "eager",
        fetchpriority: "high",
      }) +
      img({
        width: "10",
        height: "10",
        loading: "lazy",
        fetchpriority: "high",
      });
    const problems = checkPage(html, "other");
    assert.ok(problems.some((problem) => problem.includes("at most one")));
    assert.ok(problems.some((problem) => problem.includes("lazy image")));
  });

  it("ignores an img that only exists inside a code-sample attribute", () => {
    const sample =
      '<button data-code="<img class=&quot;w-80&quot; src=&quot;{post.image}&quot;>">Copy</button>';
    const real = img({
      width: "10",
      height: "10",
      loading: "lazy",
      alt: "real",
    });
    assert.deepEqual(checkPage(sample + real, "other"), []);
  });

  it("requires width and height, or an aspect-ratio", () => {
    assert.deepEqual(
      checkPage(
        img({ style: "aspect-ratio: 4 / 3", loading: "lazy" }),
        "other",
      ),
      [],
    );
    const missing = checkPage(img({ loading: "lazy", alt: "x" }), "other");
    assert.ok(missing.some((problem) => problem.includes("width and height")));
  });

  it("checks the post cover and leaves body images lazy", () => {
    const cover = picture(
      {
        alt: "swan",
        width: "1920",
        height: "1525",
        sizes: COLUMN_SIZES,
        loading: "eager",
        fetchpriority: "high",
        style: `${lqip};width:min(100%,calc(600px * 1920 / 1525));aspect-ratio:1920 / 1525`,
      },
      [400, 800, 1200, 1600],
    );
    const body = picture(
      {
        alt: "figure",
        width: "800",
        height: "600",
        sizes: COLUMN_SIZES,
        loading: "lazy",
        decoding: "async",
        style: "background-color:#112233;aspect-ratio:800 / 600",
      },
      [400, 800, 1200],
    );
    const html = `${cover}<article class="post max-w-4xl">${body}</article>`;
    assert.deepEqual(checkPage(html, "post"), []);
  });

  it("rejects a cover whose width stays automatic", () => {
    const cover = picture(
      {
        alt: "swan",
        width: "1920",
        height: "1525",
        sizes: COLUMN_SIZES,
        loading: "eager",
        fetchpriority: "high",
        style: lqip,
      },
      [400, 800, 1200, 1600],
    );
    const problems = checkPage(
      `${cover}<article class="post max-w-4xl"></article>`,
      "post",
    );
    assert.ok(problems.some((problem) => problem.includes("definite width")));
  });

  it("requires reserved book thumbnails and lazy covers below the fold", () => {
    const thumb = (high: boolean, eager: boolean) =>
      picture(
        {
          alt: "Cover of Skunk Works",
          width: "326",
          height: "500",
          sizes: "96px",
          loading: eager ? "eager" : "lazy",
          fetchpriority: high ? "high" : "auto",
          style: eager
            ? `${lqip};width:96px;height:auto;aspect-ratio:326 / 500`
            : "background-color:#aabbcc;width:96px;height:auto;aspect-ratio:326 / 500",
        },
        [96, 192],
      );
    const html = `${thumb(true, true)}${thumb(false, true)}${thumb(false, false)}`;
    assert.deepEqual(checkPage(html, "books"), []);
    const missing = checkPage(
      picture(
        {
          alt: "Cover of Skunk Works",
          width: "326",
          height: "500",
          sizes: "96px",
          loading: "eager",
          fetchpriority: "high",
          style: lqip,
        },
        [96, 192],
      ),
      "books",
    );
    assert.ok(missing.some((problem) => problem.includes("definite width")));
  });

  it("flags a cover file that is larger than the measured size", () => {
    const html = picture(
      {
        alt: "swan",
        width: "1920",
        height: "1525",
        sizes: COLUMN_SIZES,
        loading: "eager",
        fetchpriority: "high",
        style: lqip,
      },
      [800, 1200],
    );
    const pictures = parsePictures(html);
    const problems = coverByteProblems(pictures, (url) =>
      url.includes("800") ? 50_000 : 10,
    );
    assert.ok(problems.some((problem) => problem.includes("800w")));
    assert.ok(problems.some((problem) => problem.includes("avif")));
  });
});
