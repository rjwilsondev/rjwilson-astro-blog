import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { z } from "astro/zod";
import {
  bookHasReview,
  bookReviewPath,
  bookSchema,
  booksWithReviews,
  currentlyReading,
  formatRating,
  listedBooks,
  readGroups,
  type BookRecord,
} from "./books.ts";

const schema = bookSchema(z.string());

const validBook = {
  title: "Database Internals",
  author: ["Alex Petrov"],
  status: "finished" as const,
  tags: ["databases"],
};

function book(
  partial: Partial<BookRecord> & Pick<BookRecord, "id" | "title">,
): BookRecord {
  return {
    author: ["Author"],
    status: "finished",
    tags: [],
    ...partial,
  };
}

function parseMarkdown(source: string): { body: string } {
  const match = source.match(/^---\n[\s\S]*?\n---\n?([\s\S]*)$/);
  return { body: match?.[1] ?? source };
}

describe("bookSchema", () => {
  it("accepts a finished book with a cover and coverAlt", () => {
    const parsed = schema.safeParse({
      ...validBook,
      cover: "cover.jpg",
      coverAlt: "Cover of Database Internals",
    });
    assert.equal(parsed.success, true);
  });

  it("rejects a cover without coverAlt", () => {
    const parsed = schema.safeParse({
      ...validBook,
      cover: "cover.jpg",
    });
    assert.equal(parsed.success, false);
    if (!parsed.success) {
      assert.ok(
        parsed.error.issues.some((issue) => issue.path.includes("coverAlt")),
      );
    }
  });

  it("rejects a rating outside 1-5", () => {
    for (const rating of [0, 6, 3.5]) {
      const parsed = schema.safeParse({ ...validBook, rating });
      assert.equal(parsed.success, false, `rating ${rating} should fail`);
    }
  });

  it("accepts ratings from 1 to 5", () => {
    for (const rating of [1, 2, 3, 4, 5]) {
      const parsed = schema.safeParse({ ...validBook, rating });
      assert.equal(parsed.success, true, `rating ${rating} should pass`);
    }
  });
});

describe("book lists", () => {
  const catalog: BookRecord[] = [
    book({
      id: "skunk-works",
      title: "Skunk Works",
      status: "reading",
      tags: ["space"],
    }),
    book({
      id: "ddia",
      title: "Designing Data-Intensive Applications",
      rating: 5,
      tags: ["databases"],
    }),
    book({
      id: "database-internals",
      title: "Database Internals",
      tags: ["databases"],
    }),
    book({
      id: "chip-war",
      title: "Chip War",
      rating: 4,
      tags: ["computing-history"],
    }),
    book({
      id: "hackers",
      title: "Hackers",
      rating: 4,
      tags: ["computing-history"],
    }),
    book({
      id: "unix",
      title: "UNIX: A History and a Memoir",
      tags: ["computing-history"],
    }),
    book({
      id: "abandoned-quiet",
      title: "Abandoned Quietly",
      status: "abandoned",
      tags: ["ai"],
    }),
    book({
      id: "abandoned-review",
      title: "Abandoned With Notes",
      status: "abandoned",
      tags: ["ai"],
      body: "Stopped halfway.",
    }),
  ];

  it("puts currently reading books first, then read groups by tag and rating", () => {
    assert.deepEqual(
      currentlyReading(catalog).map((entry) => entry.id),
      ["skunk-works"],
    );
    assert.deepEqual(
      readGroups(catalog).map((group) => ({
        tag: group.tag,
        ids: group.books.map((entry) => entry.id),
      })),
      [
        { tag: "ai", ids: ["abandoned-review"] },
        { tag: "computing-history", ids: ["chip-war", "hackers", "unix"] },
        { tag: "databases", ids: ["ddia", "database-internals"] },
      ],
    );
    assert.deepEqual(
      listedBooks(catalog).map((entry) => entry.id),
      [
        "skunk-works",
        "abandoned-review",
        "chip-war",
        "hackers",
        "unix",
        "ddia",
        "database-internals",
      ],
    );
  });

  it("renders ratings as filled and empty stars", () => {
    assert.equal(formatRating(4), "★★★★☆");
    assert.equal(formatRating(1), "★☆☆☆☆");
  });
});

describe("book reviews", () => {
  it("builds a detail path for a fixture book with a review", () => {
    const fixturePath = join(
      dirname(fileURLToPath(import.meta.url)),
      "fixtures/reviewed-book.md",
    );
    const { body } = parseMarkdown(readFileSync(fixturePath, "utf8"));
    assert.equal(bookHasReview(body), true);

    const fixture = book({
      id: "reviewed-book",
      title: "The Mythical Man-Month",
      body,
      tags: ["computing-history"],
    });
    const paths = booksWithReviews([fixture]).map((entry) =>
      bookReviewPath(entry.id),
    );
    assert.deepEqual(paths, ["/books/reviewed-book"]);
  });

  it("does not build detail pages for the seed books", () => {
    const booksDir = join(
      dirname(fileURLToPath(import.meta.url)),
      "../data/books",
    );
    const files = readdirSync(booksDir).filter((name) => name.endsWith(".md"));
    assert.equal(files.length, 12);
    let reading = 0;
    for (const file of files) {
      const source = readFileSync(join(booksDir, file), "utf8");
      const { body } = parseMarkdown(source);
      assert.equal(bookHasReview(body), false, `${file} should have no review`);
      if (/^status:\s*reading\s*$/m.test(source)) reading += 1;
    }
    assert.equal(reading, 3);
  });
});
