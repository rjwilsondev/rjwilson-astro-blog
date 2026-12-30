import { z } from "astro/zod";

export const BOOK_STATUSES = [
  "want-to-read",
  "reading",
  "finished",
  "abandoned",
] as const;

export type BookStatus = (typeof BOOK_STATUSES)[number];

export interface BookRecord {
  id: string;
  title: string;
  subtitle?: string | undefined;
  author: string[];
  status: BookStatus;
  started?: Date | undefined;
  finished?: Date | undefined;
  rating?: number | undefined;
  tags: string[];
  cover?: unknown;
  coverAlt?: string | undefined;
  isbn?: string | undefined;
  body?: string | undefined;
}

export type Book = BookRecord & {
  readonly reviewPath: string;
  readonly authorsLabel: string;
  readonly ratingLabel?: string | undefined;
  hasReview(): boolean;
};

export interface BookGroup {
  tag: string;
  books: Book[];
}

const TAG_LABELS: Record<string, string> = {
  ai: "AI",
  databases: "Databases",
  devops: "DevOps",
  "computing-history": "Computing history",
  space: "Space",
  business: "Business",
  systems: "Systems",
  c: "C",
};

/**
 * Shared book fields. `cover` is `image()` in the content collection and a
 * string stand-in in unit tests.
 */
export function bookSchema<Cover extends z.ZodType>(cover: Cover) {
  return z
    .object({
      title: z.string(),
      subtitle: z.string().optional(),
      author: z.array(z.string()).min(1),
      status: z.enum(BOOK_STATUSES),
      started: z.date().optional(),
      finished: z.date().optional(),
      rating: z.number().int().min(1).max(5).optional(),
      tags: z.array(z.string()).default([]),
      cover: cover.optional(),
      coverAlt: z.string().optional(),
      isbn: z.string().optional(),
    })
    .refine((book) => book.cover === undefined || Boolean(book.coverAlt), {
      message: "coverAlt is required when a cover is set",
      path: ["coverAlt"],
    });
}

function formatAuthors(authors: string[]): string {
  return authors.join(", ");
}

function formatRating(rating: number): string {
  const filled = Math.max(0, Math.min(5, Math.round(rating)));
  return `${"★".repeat(filled)}${"☆".repeat(5 - filled)}`;
}

export function bookFromRecord(record: BookRecord): Book {
  return {
    ...record,
    reviewPath: `/books/${record.id}`,
    authorsLabel: formatAuthors(record.author),
    ratingLabel:
      record.rating === undefined ? undefined : formatRating(record.rating),
    hasReview() {
      return (record.body ?? "").trim().length > 0;
    },
  };
}

export function bookFromEntry(entry: {
  id: string;
  body?: string | undefined;
  data: Omit<BookRecord, "id" | "body">;
}): Book {
  return bookFromRecord({
    id: entry.id,
    body: entry.body,
    ...entry.data,
  });
}

export function formatTag(tag: string): string {
  const known = TAG_LABELS[tag];
  if (known) return known;
  return tag
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function booksWithReviews(books: Book[]): Book[] {
  return books.filter((book) => book.hasReview());
}

export function currentlyReading(books: Book[]): Book[] {
  return books
    .filter((book) => book.status === "reading")
    .sort((a, b) => a.title.localeCompare(b.title));
}

function listedAsRead(book: Book): boolean {
  return book.status === "finished";
}

function compareReadBooks(a: Book, b: Book): number {
  const ratingA = a.rating ?? 0;
  const ratingB = b.rating ?? 0;
  if (ratingA !== ratingB) return ratingB - ratingA;
  return a.title.localeCompare(b.title);
}

/** Finished books, grouped by first tag. */
export function readGroups(books: Book[]): BookGroup[] {
  const groups = new Map<string, Book[]>();
  for (const book of books.filter(listedAsRead)) {
    const tag = book.tags[0] ?? "";
    const list = groups.get(tag);
    if (list) list.push(book);
    else groups.set(tag, [book]);
  }

  return [...groups.entries()]
    .sort(([tagA], [tagB]) => {
      if (tagA === "") return 1;
      if (tagB === "") return -1;
      return tagA.localeCompare(tagB);
    })
    .map(([tag, grouped]) => ({
      tag,
      books: grouped.sort(compareReadBooks),
    }));
}

export function listedBooks(books: Book[]): Book[] {
  return [
    ...currentlyReading(books),
    ...readGroups(books).flatMap((g) => g.books),
  ];
}
