import { z } from "astro/zod";

export const BOOK_STATUSES = ["reading", "finished", "abandoned"] as const;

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

export interface BookGroup {
  tag: string;
  books: BookRecord[];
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

export function bookHasReview(body: string | undefined): boolean {
  return (body ?? "").trim().length > 0;
}

export function bookReviewPath(id: string): string {
  return `/books/${id}`;
}

export function booksWithReviews(books: BookRecord[]): BookRecord[] {
  return books.filter((book) => bookHasReview(book.body));
}

export function formatAuthors(authors: string[]): string {
  return authors.join(", ");
}

export function formatRating(rating: number): string {
  const filled = Math.max(0, Math.min(5, Math.round(rating)));
  return `${"★".repeat(filled)}${"☆".repeat(5 - filled)}`;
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

export function currentlyReading(books: BookRecord[]): BookRecord[] {
  return books
    .filter((book) => book.status === "reading")
    .sort((a, b) => a.title.localeCompare(b.title));
}

function listedAsRead(book: BookRecord): boolean {
  if (book.status === "finished") return true;
  return book.status === "abandoned" && bookHasReview(book.body);
}

function compareReadBooks(a: BookRecord, b: BookRecord): number {
  const ratingA = a.rating ?? 0;
  const ratingB = b.rating ?? 0;
  if (ratingA !== ratingB) return ratingB - ratingA;
  return a.title.localeCompare(b.title);
}

/** Finished books, plus abandoned books that have a review, grouped by first tag. */
export function readGroups(books: BookRecord[]): BookGroup[] {
  const groups = new Map<string, BookRecord[]>();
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

export function listedBooks(books: BookRecord[]): BookRecord[] {
  return [
    ...currentlyReading(books),
    ...readGroups(books).flatMap((g) => g.books),
  ];
}
