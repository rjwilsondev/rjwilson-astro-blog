import type {
  ReactionCount,
  ReactionKind,
  ReactionTargetType,
  ReactionToggleResult,
} from "@rjwilson/shared";
import type { ReactionRepository } from "../../ports/repositories.ts";
import { pendingMethod } from "./pending.ts";

export class D1ReactionRepository implements ReactionRepository {
  constructor(readonly db: D1Database) {}

  counts(
    targetType: ReactionTargetType,
    targetId: string,
  ): Promise<ReactionCount[]> {
    void targetType;
    void targetId;
    return pendingMethod("reactions", "counts")();
  }

  kindsForVisitor(
    targetType: ReactionTargetType,
    targetId: string,
    visitorHash: string,
  ): Promise<ReactionKind[]> {
    void targetType;
    void targetId;
    void visitorHash;
    return pendingMethod("reactions", "kindsForVisitor")();
  }

  toggle(input: {
    targetType: ReactionTargetType;
    targetId: string;
    kind: ReactionKind;
    visitorHash: string;
  }): Promise<ReactionToggleResult> {
    void input;
    return pendingMethod("reactions", "toggle")();
  }
}
