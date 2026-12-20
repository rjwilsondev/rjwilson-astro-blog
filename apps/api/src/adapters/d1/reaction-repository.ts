import {
  reactionKindSchema,
  type ReactionCount,
  type ReactionKind,
  type ReactionTargetType,
  type ReactionToggleResult,
} from "@rjwilson/shared";
import type { ReactionRepository } from "../../ports/repositories.ts";

const reactionKinds = reactionKindSchema.options;

interface CountRow {
  kind: string;
  count: number;
}

interface KindRow {
  kind: string;
}

/**
 * Flip a reaction and its rollup in one batch.
 * `changes()` chooses insert vs delete, so the pair cannot double-count.
 */
const DELETE_REACTION = `DELETE FROM reactions
WHERE target_type = ? AND target_id = ? AND kind = ? AND visitor_hash = ?`;

const INSERT_REACTION = `INSERT INTO reactions (
  target_type, target_id, kind, visitor_hash, created_at
)
SELECT ?, ?, ?, ?, ?
WHERE changes() = 0`;

const INCREMENT_COUNT = `INSERT INTO reaction_counts (
  target_type, target_id, kind, count
)
SELECT ?, ?, ?, 1
WHERE changes() = 1
ON CONFLICT (target_type, target_id, kind)
DO UPDATE SET count = count + 1`;

const DECREMENT_COUNT = `UPDATE reaction_counts
SET count = count - 1
WHERE target_type = ? AND target_id = ? AND kind = ? AND changes() = 0`;

const DELETE_ZERO_COUNT = `DELETE FROM reaction_counts
WHERE target_type = ? AND target_id = ? AND kind = ? AND count <= 0`;

const SELECT_COUNTS = `SELECT kind, count
FROM reaction_counts
WHERE target_type = ? AND target_id = ?`;

const SELECT_VISITOR_KINDS = `SELECT kind
FROM reactions
WHERE target_type = ? AND target_id = ? AND visitor_hash = ?`;

export class D1ReactionRepository implements ReactionRepository {
  constructor(readonly db: D1Database) {}

  async counts(
    targetType: ReactionTargetType,
    targetId: string,
  ): Promise<ReactionCount[]> {
    const result = await this.db
      .prepare(SELECT_COUNTS)
      .bind(targetType, targetId)
      .all<CountRow>();
    return orderedCounts(result.results);
  }

  async kindsForVisitor(
    targetType: ReactionTargetType,
    targetId: string,
    visitorHash: string,
  ): Promise<ReactionKind[]> {
    const result = await this.db
      .prepare(SELECT_VISITOR_KINDS)
      .bind(targetType, targetId, visitorHash)
      .all<KindRow>();
    return orderedKinds(result.results.map((row) => row.kind));
  }

  async toggle(input: {
    targetType: ReactionTargetType;
    targetId: string;
    kind: ReactionKind;
    visitorHash: string;
  }): Promise<ReactionToggleResult> {
    const createdAt = new Date().toISOString();
    const { targetType, targetId, kind, visitorHash } = input;
    const results = await this.db.batch([
      this.db
        .prepare(DELETE_REACTION)
        .bind(targetType, targetId, kind, visitorHash),
      this.db
        .prepare(INSERT_REACTION)
        .bind(targetType, targetId, kind, visitorHash, createdAt),
      this.db.prepare(INCREMENT_COUNT).bind(targetType, targetId, kind),
      this.db.prepare(DECREMENT_COUNT).bind(targetType, targetId, kind),
      this.db.prepare(DELETE_ZERO_COUNT).bind(targetType, targetId, kind),
      this.db
        .prepare(SELECT_VISITOR_KINDS)
        .bind(targetType, targetId, visitorHash),
      this.db.prepare(SELECT_COUNTS).bind(targetType, targetId),
    ]);
    const activeRows = results[5]?.results ?? [];
    const countRows = results[6]?.results ?? [];
    const active = activeRows.some((row) => {
      const kindRow = row as KindRow;
      return kindRow.kind === kind;
    });
    return {
      active,
      counts: orderedCounts(countRows as CountRow[]),
    };
  }
}

function orderedCounts(rows: readonly CountRow[]): ReactionCount[] {
  const totals = new Map<ReactionKind, number>();
  for (const row of rows) {
    const kind = knownKind(row.kind);
    if (!kind) continue;
    const count = Number(row.count);
    if (!Number.isInteger(count) || count <= 0) continue;
    totals.set(kind, count);
  }
  const counts: ReactionCount[] = [];
  for (const kind of reactionKinds) {
    const count = totals.get(kind);
    if (count !== undefined) counts.push({ kind, count });
  }
  return counts;
}

function orderedKinds(values: readonly string[]): ReactionKind[] {
  const selected = new Set<ReactionKind>();
  for (const value of values) {
    const kind = knownKind(value);
    if (kind) selected.add(kind);
  }
  return reactionKinds.filter((kind) => selected.has(kind));
}

function knownKind(value: string): ReactionKind | null {
  const parsed = reactionKindSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
