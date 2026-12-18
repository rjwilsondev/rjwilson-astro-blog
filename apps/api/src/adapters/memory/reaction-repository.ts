import type {
  ReactionCount,
  ReactionKind,
  ReactionTargetType,
  ReactionToggleResult,
} from "@rjwilson/shared";
import type { ReactionRepository } from "../../ports/repositories.ts";

interface ReactionRow {
  targetType: ReactionTargetType;
  targetId: string;
  kind: ReactionKind;
  visitorHash: string;
}

export class MemoryReactionRepository implements ReactionRepository {
  private readonly rows: ReactionRow[] = [];

  async counts(
    targetType: ReactionTargetType,
    targetId: string,
  ): Promise<ReactionCount[]> {
    const totals = new Map<ReactionKind, number>();
    for (const row of this.rows) {
      if (row.targetType !== targetType || row.targetId !== targetId) continue;
      totals.set(row.kind, (totals.get(row.kind) ?? 0) + 1);
    }
    return [...totals.entries()]
      .map(([kind, count]) => ({ kind, count }))
      .sort((left, right) => left.kind.localeCompare(right.kind));
  }

  async kindsForVisitor(
    targetType: ReactionTargetType,
    targetId: string,
    visitorHash: string,
  ): Promise<ReactionKind[]> {
    return this.rows
      .filter(
        (row) =>
          row.targetType === targetType &&
          row.targetId === targetId &&
          row.visitorHash === visitorHash,
      )
      .map((row) => row.kind);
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
    let active: boolean;
    if (index === -1) {
      this.rows.push({ ...input });
      active = true;
    } else {
      this.rows.splice(index, 1);
      active = false;
    }
    return {
      active,
      counts: await this.counts(input.targetType, input.targetId),
    };
  }
}
