import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ringOffset, scrollProgress } from "./scrollProgress.ts";

const span = { top: 200, height: 1000, viewport: 400 };

describe("scrollProgress", () => {
  it("does not track a target that fits in the viewport", () => {
    const progress = scrollProgress(0, { top: 0, height: 400, viewport: 800 });
    assert.equal(progress.value, null);
    assert.equal(progress.percent, 0);
  });

  it("starts at the target top and finishes at its bottom", () => {
    assert.equal(scrollProgress(200, span).value, 0);
    assert.equal(scrollProgress(0, span).percent, 0);

    const halfway = scrollProgress(200 + 300, span);
    assert.equal(halfway.value, 0.5);
    assert.equal(halfway.percent, 50);

    const done = scrollProgress(200 + 600, span);
    assert.equal(done.value, 1);
    assert.equal(done.percent, 100);
    assert.equal(scrollProgress(5000, span).value, 1);
  });

  it("ignores non-finite measurements", () => {
    const progress = scrollProgress(0, {
      top: 0,
      height: Number.NaN,
      viewport: 800,
    });
    assert.equal(progress.value, null);
    assert.equal(progress.percent, 0);
  });
});

describe("ringOffset", () => {
  it("empties the ring at the start and closes it at the end", () => {
    assert.equal(ringOffset(0, 120), 120);
    assert.equal(ringOffset(0.5, 120), 60);
    assert.equal(ringOffset(1, 120), 0);
  });

  it("clamps progress and ignores a broken measurement", () => {
    assert.equal(ringOffset(-1, 120), 120);
    assert.equal(ringOffset(2, 120), 0);
    assert.equal(ringOffset(Number.NaN, 120), 120);
    assert.equal(ringOffset(0.5, 0), 0);
  });
});
