import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatReadingTime,
  readingTime,
  readingTimeDuration,
} from "./readingTime.ts";

describe("readingTime", () => {
  it("returns nothing to read for an empty source", () => {
    const estimate = readingTime("  \n");
    assert.equal(estimate.words, 0);
    assert.equal(estimate.images, 0);
    assert.equal(estimate.minutes, 0);
    assert.equal(estimate.label, "0 min read");
    assert.equal(estimate.duration, "PT0M");
  });

  it("rounds a short phrase up to one minute", () => {
    const estimate = readingTime("Hello there.");
    assert.equal(estimate.words, 2);
    assert.equal(estimate.minutes, 1);
    assert.equal(estimate.label, "1 min read");
  });

  it("uses words per minute for longer prose", () => {
    const estimate = readingTime(`${"word ".repeat(450)}`, {
      wordsPerMinute: 200,
    });
    assert.equal(estimate.words, 450);
    assert.equal(estimate.seconds, (450 / 200) * 60);
    assert.equal(estimate.minutes, 2);
    assert.equal(estimate.duration, "PT2M");
  });

  it("keeps link text and drops the url and emphasis marks", () => {
    let received = "";
    const estimate = readingTime(
      "**Hello** [world](https://example.com/post)",
      {
        countWords: (text) => {
          received = text;
          return 10;
        },
        wordsPerMinute: 200,
      },
    );

    assert.match(received, /Hello/);
    assert.match(received, /world/);
    assert.doesNotMatch(received, /example\.com/);
    assert.doesNotMatch(received, /\*\*/);
    assert.equal(estimate.words, 10);
    assert.equal(estimate.minutes, 1);
  });

  it("skips fenced code unless asked to count it", () => {
    const source = "Read this.\n\n```js\nconst hidden = true;\n```\n\nDone.";
    const prose = readingTime(source);
    const withCode = readingTime(source, { includeCode: true });

    assert.equal(prose.words, 3);
    assert.ok(withCode.words > prose.words);
  });

  it("skips pre blocks and always skips scripts", () => {
    const source =
      "<p>Visible words</p><pre><code>not this</code></pre><script>var no = 1;</script>";
    assert.equal(readingTime(source).words, 2);
    assert.equal(readingTime(source, { includeCode: true }).words, 4);
  });

  it("counts images without charging time until the curve is enabled", () => {
    const source =
      '![A swan](swan.jpg)\n\n<img alt="cygnet" src="c.jpg"> Hello';
    const plain = readingTime(source);
    const curved = readingTime(source, { imageSeconds: 12 });

    assert.equal(plain.images, 2);
    assert.equal(plain.words, 1);
    assert.equal(plain.seconds, 60 / 200);
    assert.equal(curved.images, 2);
    assert.equal(curved.seconds, 60 / 200 + 12 + 11);
  });

  it("caps the per-image floor at the first image cost", () => {
    const estimate = readingTime("![a](a.png)", {
      imageSeconds: 10,
      imageSecondsFloor: 100,
    });
    assert.equal(estimate.images, 1);
    assert.equal(estimate.seconds, 10);
  });

  it("lets a caller replace the word counter", () => {
    const estimate = readingTime("ignored", {
      countWords: () => 400,
      wordsPerMinute: 200,
    });
    assert.equal(estimate.words, 400);
    assert.equal(estimate.minutes, 2);
  });

  it("rejects speeds and counters that cannot be an estimate", () => {
    assert.throws(() => readingTime("a", { wordsPerMinute: 0 }), RangeError);
    assert.throws(() => readingTime("a", { imageSeconds: -1 }), RangeError);
    assert.throws(
      () => readingTime("a", { countWords: () => Number.NaN }),
      RangeError,
    );
  });
});

describe("formatReadingTime", () => {
  it("formats whole minutes", () => {
    assert.equal(formatReadingTime(4), "4 min read");
    assert.equal(formatReadingTime(1.2), "1 min read");
    assert.equal(readingTimeDuration(4), "PT4M");
  });
});
