import type {
  AdminComment,
  Comment,
  CommentStatus,
  NewComment,
  Page,
  PageQuery,
} from "@rjwilson/shared";
import { createCommentId } from "../../lib/comment-id.ts";
import { slicePage } from "../../lib/comment-page.ts";
import type { CommentRepository } from "../../ports/repositories.ts";

export class MemoryCommentRepository implements CommentRepository {
  private readonly rows: AdminComment[] = [];

  constructor(private readonly clock: () => Date = () => new Date()) {}

  async listApproved(
    postSlug: string,
    page: PageQuery,
  ): Promise<Page<Comment>> {
    const approved = this.rows
      .filter((row) => row.postSlug === postSlug && row.status === "approved")
      .sort(oldestFirst);
    const result = slicePage(approved, page);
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
      .sort(newestFirst);
    return slicePage(matched, page);
  }

  async insert(input: NewComment): Promise<AdminComment> {
    const now = this.clock();
    const row: AdminComment = {
      id: createCommentId(now.getTime()),
      postSlug: input.postSlug,
      parentId: input.parentId ?? null,
      authorName: input.authorName,
      authorEmail: input.authorEmail ?? null,
      authorHash: input.authorHash ?? null,
      bodyMd: input.bodyMd,
      bodyHtml: input.bodyHtml,
      status: input.status ?? "pending",
      flags: input.flags ?? null,
      createdAt: now.toISOString(),
      updatedAt: null,
    };
    this.rows.push(row);
    return row;
  }

  async setStatus(id: string, status: CommentStatus): Promise<boolean> {
    const row = this.rows.find((item) => item.id === id);
    if (!row) return false;
    row.status = status;
    row.updatedAt = this.clock().toISOString();
    return true;
  }

  async delete(id: string): Promise<boolean> {
    const index = this.rows.findIndex((item) => item.id === id);
    if (index === -1) return false;
    const removed = this.rows[index];
    if (!removed) return false;
    this.rows.splice(index, 1);
    for (const row of this.rows) {
      if (row.parentId === removed.id) row.parentId = null;
    }
    return true;
  }
}

function oldestFirst(
  left: { createdAt: string; id: string },
  right: { createdAt: string; id: string },
): number {
  return compare(left, right);
}

function newestFirst(
  left: { createdAt: string; id: string },
  right: { createdAt: string; id: string },
): number {
  return compare(right, left);
}

function compare(
  left: { createdAt: string; id: string },
  right: { createdAt: string; id: string },
): number {
  const created = left.createdAt.localeCompare(right.createdAt);
  if (created !== 0) return created;
  return left.id.localeCompare(right.id);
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
