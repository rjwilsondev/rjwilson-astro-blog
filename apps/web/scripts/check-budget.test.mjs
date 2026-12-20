import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { brotliCompressSync, constants } from "node:zlib";
import {
  ARTICLE_MARKER,
  BROTLI_QUALITY,
  GROWTH_RATIO,
  PAGE_BUDGET,
  POST_HEAD_BUDGET,
  brotliSize,
  evaluate,
  isBlogPost,
  isDemo,
  measureHtml,
  routeFromRelative,
} from "./check-budget.mjs";

function fat(bytes) {
  return randomBytes(bytes).toString("base64");
}

function baselineFor(measurements) {
  return {
    brotliQuality: BROTLI_QUALITY,
    pages: Object.fromEntries(
      measurements.map((measurement) => [
        measurement.route,
        { bytes: measurement.bytes },
      ]),
    ),
  };
}

describe("check-budget", () => {
  it("compresses at Brotli quality 4", () => {
    const source = Buffer.from("performance budget ".repeat(400));
    const quality4 = brotliCompressSync(source, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 4 },
    }).length;
    const quality11 = brotliCompressSync(source, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
    }).length;
    assert.equal(brotliSize(source), quality4);
    assert.notEqual(quality4, quality11);
  });

  it("maps built HTML paths to routes", () => {
    assert.equal(routeFromRelative("index.html"), "/");
    assert.equal(routeFromRelative("404.html"), "/404");
    assert.equal(routeFromRelative("blog/index.html"), "/blog");
    assert.equal(
      routeFromRelative("blog/welcome-to-my-blog/index.html"),
      "/blog/welcome-to-my-blog",
    );
    assert.equal(isBlogPost("/blog"), false);
    assert.equal(isBlogPost("/blog/welcome-to-my-blog"), true);
    assert.equal(isDemo("/demos/network-waterfall"), true);
    assert.equal(isDemo("/about"), false);
  });

  it("measures an unlisted demo without applying the page budget", () => {
    const demo = measureHtml(
      "/demos/network-waterfall",
      `<p>${fat(20_000)}</p>`,
    );
    assert.equal(demo.kind, "demo");
    assert.ok(demo.bytes > PAGE_BUDGET);
    const result = evaluate([demo], baselineFor([demo]));
    assert.deepEqual(result.failures, []);
  });

  it("fails a non-post page over 14,000 B and passes one under it", () => {
    const over = measureHtml("/about", `<p>${fat(20_000)}</p>`);
    const under = measureHtml("/about", "<p>Short page.</p>");
    assert.ok(over.bytes > PAGE_BUDGET);
    assert.ok(under.bytes < PAGE_BUDGET);

    const overResult = evaluate([over], baselineFor([over]));
    assert.equal(overResult.warnings.length, 0);
    assert.equal(overResult.failures.length, 1);
    assert.match(overResult.failures[0], /\/about/);

    const underResult = evaluate([under], baselineFor([under]));
    assert.deepEqual(underResult.failures, []);
    assert.deepEqual(underResult.warnings, []);
  });

  it("budgets a post on the bytes before the article, not the whole file", () => {
    const head = "<!doctype html><head><title>Post</title></head><body>";
    const longBody = measureHtml(
      "/blog/long",
      `${head}${ARTICLE_MARKER}"><p>${fat(20_000)}</p></article>`,
    );
    assert.ok(longBody.bytes > PAGE_BUDGET);
    assert.ok(longBody.beforeArticle < POST_HEAD_BUDGET);
    assert.deepEqual(
      evaluate([longBody], baselineFor([longBody])).failures,
      [],
    );

    const heavyHead = measureHtml(
      "/blog/heavy",
      `<head>${fat(20_000)}</head><body>${ARTICLE_MARKER}"></article>`,
    );
    assert.ok(heavyHead.beforeArticle > POST_HEAD_BUDGET);
    const heavyResult = evaluate([heavyHead], baselineFor([heavyHead]));
    assert.equal(heavyResult.failures.length, 1);
    assert.match(heavyResult.failures[0], /before the article/);

    const unmarked = measureHtml("/blog/missing", "<p>No article.</p>");
    assert.equal(unmarked.beforeArticle, null);
    assert.match(
      evaluate([unmarked], baselineFor([unmarked])).failures[0],
      /no <article class="post/,
    );
  });

  it("warns when a page grows by more than 10% and still passes the budget", () => {
    const page = { route: "/", kind: "page", bytes: 1_100 };
    const recorded = {
      brotliQuality: BROTLI_QUALITY,
      pages: { "/": { bytes: 1_000 } },
    };
    // 1,100 is 10% over 1,000, which is the limit and not a warning.
    assert.equal((1_100 - 1_000) / 1_000, GROWTH_RATIO);
    const onTheLine = evaluate([page], recorded);
    assert.deepEqual(onTheLine.failures, []);
    assert.deepEqual(onTheLine.warnings, []);

    const justOver = evaluate([page], {
      brotliQuality: BROTLI_QUALITY,
      pages: { "/": { bytes: 999 } },
    });
    assert.deepEqual(justOver.failures, []);
    assert.equal(justOver.warnings.length, 1);
    assert.match(justOver.warnings[0], /grew/);
  });

  it("rejects a baseline recorded at another Brotli quality", () => {
    const page = measureHtml("/", "<p>Home.</p>");
    const result = evaluate([page], {
      brotliQuality: 11,
      pages: { "/": { bytes: page.bytes } },
    });
    assert.match(result.failures[0], /brotliQuality 4/);
  });
});
