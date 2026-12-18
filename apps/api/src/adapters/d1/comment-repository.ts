import type {
  AdminComment,
  Comment,
  CommentStatus,
  NewComment,
  Page,
  PageQuery,
} from "@rjwilson/shared";
import type { CommentRepository } from "../../ports/repositories.ts";
import { pendingMethod } from "./pending.ts";

export class D1CommentRepository implements CommentRepository {
  constructor(readonly db: D1Database) {}

  listApproved(postSlug: string, page: PageQuery): Promise<Page<Comment>> {
    void postSlug;
    void page;
    return pendingMethod("comments", "listApproved")();
  }

  listByStatus(
    status: CommentStatus,
    page: PageQuery,
  ): Promise<Page<AdminComment>> {
    void status;
    void page;
    return pendingMethod("comments", "listByStatus")();
  }

  insert(input: NewComment): Promise<AdminComment> {
    void input;
    return pendingMethod("comments", "insert")();
  }

  setStatus(id: string, status: CommentStatus): Promise<boolean> {
    void id;
    void status;
    return pendingMethod("comments", "setStatus")();
  }

  delete(id: string): Promise<boolean> {
    void id;
    return pendingMethod("comments", "delete")();
  }
}
