import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BOOK_COVER_WIDTH,
  BOOK_THUMB_WIDTH,
  bookCoverStyle,
  bookThumbStyle,
  cardSizeStyle,
  cardSizes,
  COLUMN_SIZES,
  columnSizes,
  coverSizeStyle,
  imageSlots,
  listImagePriority,
  slotSizes,
  sourceHasToc,
  TOC_COLUMN_SIZES,
} from "./imageSlots.ts";

describe("imageSlots", () => {
  it("uses the column sizes for the cover and post body", () => {
    assert.equal(imageSlots.cover.sizes, COLUMN_SIZES);
    assert.equal(imageSlots.body.sizes, COLUMN_SIZES);
    assert.equal(columnSizes(false), COLUMN_SIZES);
    assert.equal(columnSizes(true), TOC_COLUMN_SIZES);
    assert.equal(sourceHasToc("## What I've accomplished\n"), true);
    assert.equal(sourceHasToc("Just a paragraph.\n"), false);
    assert.deepEqual(imageSlots.cover.widths, [400, 800, 1200, 1600]);
    assert.deepEqual(imageSlots.body.widths, [400, 800, 1200]);
    assert.deepEqual(imageSlots.portrait.widths, [144, 288]);
    assert.equal(imageSlots.portrait.sizes, "144px");
    assert.deepEqual(imageSlots.card.widths, [400, 800, 1200]);
    assert.deepEqual(imageSlots.book.widths, [96, 192]);
    assert.equal(imageSlots.book.sizes, `${BOOK_THUMB_WIDTH}px`);
    assert.deepEqual(imageSlots.bookCover.widths, [200, 400]);
    assert.equal(imageSlots.bookCover.sizes, `${BOOK_COVER_WIDTH}px`);
  });

  it("reserves book thumbnail and cover boxes", () => {
    assert.equal(
      bookThumbStyle(326, 500),
      "width:96px;height:auto;aspect-ratio:326 / 500",
    );
    assert.equal(
      bookCoverStyle(326, 500),
      "width:min(100%,200px);height:auto;aspect-ratio:326 / 500",
    );
    assert.throws(() => bookThumbStyle(0, 500), RangeError);
  });

  it("sizes a card from its aspect ratio at 288px tall", () => {
    // swans.jpg is 1920×1525. 288 × 1920/1525 rounds to 363.
    assert.equal(cardSizes(1920, 1525), "363px");
    assert.equal(slotSizes("card", { width: 1920, height: 1525 }), "363px");
    assert.equal(slotSizes("portrait", { width: 399, height: 378 }), "144px");
  });

  it("rejects a card image with no pixels", () => {
    assert.throws(() => cardSizes(0, 100), RangeError);
  });

  it("gives the cover a definite width that respects the 600px height cap", () => {
    const style = coverSizeStyle(1920, 1525);
    assert.match(style, /width:min\(100%,calc\(600px \* 1920 \/ 1525\)\)/);
    assert.match(style, /aspect-ratio:1920 \/ 1525/);
    assert.match(style, /max-height:600px/);
    assert.doesNotMatch(style, /width:auto/);
    assert.throws(() => coverSizeStyle(0, 1525), RangeError);
  });

  it("gives a card a definite width from its aspect ratio", () => {
    const style = cardSizeStyle(1920, 1525);
    assert.match(style, /width:min\(100%,calc\(288px \* 1920 \/ 1525\)\)/);
    assert.match(style, /aspect-ratio:1920 \/ 1525/);
    assert.throws(() => cardSizeStyle(1920, 0), RangeError);
  });

  it("marks the first two list images priority and only the first high", () => {
    assert.deepEqual(listImagePriority(0), {
      priority: true,
      highPriority: true,
    });
    assert.deepEqual(listImagePriority(1), {
      priority: true,
      highPriority: false,
    });
    assert.deepEqual(listImagePriority(2), {
      priority: false,
      highPriority: false,
    });
  });
});
