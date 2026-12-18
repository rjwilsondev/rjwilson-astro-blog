import {
  reactionKindSchema,
  type ReactionCount,
  type ReactionKind,
  type ReactionTargetType,
  type ReactionToggleResult,
} from "@rjwilson/shared";
import type { ReactionRepository } from "../../ports/repositories.ts";

const reactionKinds = reactionKindSchema.options;

interface ReactionRow {
  targetType: ReactionTargetType;
  targetId: string;
  kind: ReactionKind;
  visitorHash: string;
}

/**
 * In-memory stand-in. The row insert/delete and the rollup update happen
 * together, with no await between them, matching the D1 `db.batch()` write.
 */
export class MemoryReactionRepository implements ReactionRepository {
  private readonly rows: ReactionRow[] = [];
  private readonly rollup = new Map<string, number>();

  async counts(
    targetType: ReactionTargetType,
    targetId: string,
  ): Promise<ReactionCount[]> {
    const counts: ReactionCount[] = [];
    for (const kind of reactionKinds) {
      const count = this.rollup.get(rollupKey(targetType, targetId, kind)) ?? 0;
      if (count > 0) counts.push({ kind, count });
    }
    return counts;
  }

  async kindsForVisitor(
    targetType: ReactionTargetType,
    targetId: string,
    visitorHash: string,
  ): Promise<ReactionKind[]> {
    const selected = new Set(
      this.rows
        .filter(
          (row) =>
            row.targetType === targetType &&
            row.targetId === targetId &&
            row.visitorHash === visitorHash,
        )
        .map((row) => row.kind),
    );
    return reactionKinds.filter((kind) => selected.has(kind));
  }

  async toggle(input: {
    targetType: ReactionTargetType;
    targetId: string;
    kind: ReactionKind;
    visitorHash: string;
  }): Promise<ReactionToggleResult> {
    const index = this.rows.findIndex(
      (row) =>
        row.targetType === input.targetType &&
        row.targetId === input.targetId &&
        row.kind === input.kind &&
        row.visitorHash === input.visitorHash,
    );
    const key = rollupKey(input.targetType, input.targetId, input.kind);
    let active: boolean;
    if (index === -1) {
      this.rows.push({ ...input });
      this.rollup.set(key, (this.rollup.get(key) ?? 0) + 1);
      active = true;
    } else {
      this.rows.splice(index, 1);
      const next = (this.rollup.get(key) ?? 0) - 1;
      if (next <= 0) this.rollup.delete(key);
      else this.rollup.set(key, next);
      active = false;
    }
    return {
      active,
      counts: await this.counts(input.targetType, input.targetId),
    };
  }
}

function rollupKey(
  targetType: ReactionTargetType,
  targetId: string,
  kind: ReactionKind,
): string {
  return `${targetType}\u0000${targetId}\u0000${kind}`;
}
