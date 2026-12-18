import type { RecordView, ViewCount } from "@rjwilson/shared";
import type { ViewCounterRepository } from "../../ports/repositories.ts";

interface ViewRow {
  post_slug: string;
  total: number;
  unique_total: number;
}

/** Stay under D1's bound-parameter cap. Larger reads go out as one batch. */
const SLUG_CHUNK = 40;

const INSERT_UNIQUE = `
INSERT OR IGNORE INTO post_view_uniques_daily (post_slug, day, visitor_hash)
VALUES (?, ?, ?)
`;

// `changes()` is the INSERT OR IGNORE on this connection. A repeat visitor
// on the same UTC day writes the counter row only: total + 1, unique + 0.
const UPSERT_TOTAL = `
INSERT INTO post_views (post_slug, total, unique_total, updated_at)
VALUES (?, 1, changes(), ?)
ON CONFLICT(post_slug) DO UPDATE SET
  total = total + 1,
  unique_total = unique_total + changes(),
  updated_at = excluded.updated_at
RETURNING post_slug, total, unique_total
`;

const SELECT_ONE = `
SELECT post_slug, total, unique_total
FROM post_views
WHERE post_slug = ?
`;

const DELETE_EXPIRED = `
DELETE FROM post_view_uniques_daily
WHERE day < ?
`;

/**
 * Lifetime totals in `post_views`. One counted view writes that row.
 * The daily dedupe insert is in the same `db.batch()`, so recording is
 * two statements and one round trip.
 */
export class D1ViewCounterRepository implements ViewCounterRepository {
  constructor(readonly db: D1Database) {}

  async get(postSlug: string): Promise<ViewCount> {
    const row = await this.db
      .prepare(SELECT_ONE)
      .bind(postSlug)
      .first<ViewRow>();
    return row ? toCount(row) : emptyCount(postSlug);
  }

  async getMany(postSlugs: string[]): Promise<ViewCount[]> {
    if (postSlugs.length === 0) return [];
    const chunks = chunk(postSlugs, SLUG_CHUNK);
    const found = new Map<string, ViewCount>();
    if (chunks.length === 1) {
      for (const row of await this.selectChunk(chunks[0]!)) {
        found.set(row.post_slug, toCount(row));
      }
    } else {
      const selected = await this.db.batch<ViewRow>(
        chunks.map((slugs) => this.chunkStatement(slugs)),
      );
      for (const result of selected) {
        for (const row of result.results) {
          found.set(row.post_slug, toCount(row));
        }
      }
    }
    return postSlugs.map(
      (postSlug) => found.get(postSlug) ?? emptyCount(postSlug),
    );
  }

  async record(input: RecordView): Promise<ViewCount> {
    const updatedAt = new Date().toISOString();
    const [, written] = await this.db.batch<ViewRow>([
      this.db
        .prepare(INSERT_UNIQUE)
        .bind(input.postSlug, input.utcDate, input.visitorHash),
      this.db.prepare(UPSERT_TOTAL).bind(input.postSlug, updatedAt),
    ]);
    const row = written?.results[0];
    if (!row) {
      throw new Error("View count was not stored.");
    }
    return toCount(row);
  }

  async purgeDailyUniquesBefore(utcDate: string): Promise<number> {
    const result = await this.db.prepare(DELETE_EXPIRED).bind(utcDate).run();
    return result.meta.changes ?? 0;
  }

  private chunkStatement(postSlugs: string[]): D1PreparedStatement {
    const placeholders = postSlugs.map(() => "?").join(", ");
    return this.db
      .prepare(
        `SELECT post_slug, total, unique_total
         FROM post_views
         WHERE post_slug IN (${placeholders})`,
      )
      .bind(...postSlugs);
  }

  private async selectChunk(postSlugs: string[]): Promise<ViewRow[]> {
    const selected = await this.chunkStatement(postSlugs).all<ViewRow>();
    return selected.results;
  }
}

function chunk<T>(values: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

function toCount(row: ViewRow): ViewCount {
  return {
    postSlug: row.post_slug,
    total: Number(row.total),
    uniqueTotal: Number(row.unique_total),
  };
}

function emptyCount(postSlug: string): ViewCount {
  return { postSlug, total: 0, uniqueTotal: 0 };
}
