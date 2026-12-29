import type {
  AdminComment,
  Comment,
  CommentStatus,
  NewComment,
  Page,
  PageQuery,
} from "@rjwilson/shared";
import { paginate } from "../../lib/page.ts";
import type { CommentRepository } from "../../ports/repositories.ts";

export class MemoryCommentRepository implements CommentRepository {
  private readonly rows: AdminComment[] = [];

  async listApproved(
    postSlug: string,
    page: PageQuery,
  ): Promise<Page<Comment>> {
    const approved = this.rows
      .filter((row) => row.postSlug === postSlug && row.status === "approved")
      .sort(byCreatedAt);
    const result = paginate(approved, page);
    return {
      nextCursor: result.nextCursor,
      items: result.items.map(toPublicComment),
    };
  }

  async listByStatus(
    status: CommentStatus,
    page: PageQuery,
  ): Promise<Page<AdminComment>> {
    const matched = this.rows
      .filter((row) => row.status === status)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    return paginate(matched, page);
  }

  async insert(input: NewComment): Promise<AdminComment> {
    const now = new Date().toISOString();
    const row: AdminComment = {
      id: crypto.randomUUID(),
      postSlug: input.postSlug,
      parentId: input.parentId ?? null,
      authorName: input.authorName,
      authorEmail: input.authorEmail ?? null,
      authorHash: input.authorHash ?? null,
      bodyMd: input.bodyMd,
      bodyHtml: input.bodyHtml,
      status: input.status ?? "pending",
      flags: input.flags ?? null,
      createdAt: now,
      updatedAt: null,
    };
    this.rows.push(row);
    return row;
  }

  async setStatus(id: string, status: CommentStatus): Promise<boolean> {
    const row = this.rows.find((item) => item.id === id);
    if (!row) return false;
    row.status = status;
    row.updatedAt = new Date().toISOString();
    return true;
  }

  async delete(id: string): Promise<boolean> {
    const index = this.rows.findIndex((item) => item.id === id);
    if (index === -1) return false;
    this.rows.splice(index, 1);
    return true;
  }
}

function byCreatedAt(
  left: { createdAt: string },
  right: { createdAt: string },
): number {
  return left.createdAt.localeCompare(right.createdAt);
}

function toPublicComment(row: AdminComment): Comment {
  return {
    id: row.id,
    postSlug: row.postSlug,
    parentId: row.parentId,
    authorName: row.authorName,
    bodyMd: row.bodyMd,
    bodyHtml: row.bodyHtml,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
