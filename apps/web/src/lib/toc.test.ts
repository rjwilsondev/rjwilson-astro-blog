import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { headingHref, tableOfContents, type TocHeading } from "./toc.ts";

function heading(
  depth: number,
  text: string,
  slug = text.toLowerCase().replaceAll(" ", "-"),
): TocHeading {
  return { depth, slug, text };
}

describe("tableOfContents", () => {
  it("returns nothing when there are no included headings", () => {
    assert.deepEqual(tableOfContents([]), []);
    assert.deepEqual(
      tableOfContents([
        heading(1, "Title"),
        heading(4, "A detail"),
        heading(5, "A finer detail"),
        heading(6, "A footnote"),
      ]),
      [],
    );
  });

  it("keeps h2 and h3 headings in source order", () => {
    const items = tableOfContents([
      heading(2, "What I've accomplished"),
      heading(1, "Ignored title"),
      heading(3, "Markdown headers"),
      heading(4, "Ignored detail"),
      heading(2, "What's next"),
    ]);

    assert.deepEqual(
      items.map((item) => item.text),
      ["What I've accomplished", "What's next"],
    );
    assert.deepEqual(
      items[0]?.children.map((item) => item.text),
      ["Markdown headers"],
    );
    assert.deepEqual(items[1]?.children, []);
    assert.equal(items[0]?.depth, 2);
    assert.equal(items[0]?.children[0]?.depth, 3);
  });

  it("nests each h3 under the nearest preceding h2", () => {
    const items = tableOfContents([
      heading(2, "First"),
      heading(3, "First child"),
      heading(3, "Second child"),
      heading(2, "Second"),
      heading(3, "Other child"),
    ]);

    assert.deepEqual(
      items.map((item) => [
        item.slug,
        item.children.map((child) => child.slug),
      ]),
      [
        ["first", ["first-child", "second-child"]],
        ["second", ["other-child"]],
      ],
    );
  });

  it("keeps an h3 that appears before any h2 at the top level", () => {
    const items = tableOfContents([
      heading(3, "Preamble"),
      heading(3, "Still early"),
      heading(2, "Body"),
      heading(3, "Inside"),
    ]);

    assert.deepEqual(
      items.map((item) => item.slug),
      ["preamble", "still-early", "body"],
    );
    assert.deepEqual(
      items[2]?.children.map((item) => item.slug),
      ["inside"],
    );
  });

  it("drops headings with a blank slug or blank text", () => {
    const items = tableOfContents([
      heading(2, "   ", "kept-slug"),
      heading(2, "Visible", "   "),
      heading(2, " Kept ", "kept"),
      { depth: 3, slug: "child", text: "\nChild\ttext " },
    ]);

    assert.deepEqual(
      items.map((item) => [item.slug, item.text]),
      [["kept", "Kept"]],
    );
    assert.deepEqual(items[0]?.children, [
      { depth: 3, slug: "child", text: "Child text", children: [] },
    ]);
  });

  it("does not treat a non-integer depth as a heading", () => {
    assert.deepEqual(
      tableOfContents([
        heading(2.5, "Nope"),
        heading(Number.NaN, "Also no"),
        heading(2, "Yes"),
      ]),
      [
        {
          depth: 2,
          slug: "yes",
          text: "Yes",
          children: [],
        },
      ],
    );
  });

  it("preserves slug spelling and does not rewrite the input list", () => {
    const headings = [heading(2, "What's next", "whats-next")];
    const snapshot = structuredClone(headings);

    const items = tableOfContents(headings);

    assert.equal(items[0]?.slug, "whats-next");
    assert.deepEqual(headings, snapshot);
  });
});

describe("headingHref", () => {
  it("builds a fragment and encodes characters that would break a url", () => {
    assert.equal(headingHref("whats-next"), "#whats-next");
    assert.equal(headingHref("a/b c"), "#a%2Fb%20c");
  });
});
