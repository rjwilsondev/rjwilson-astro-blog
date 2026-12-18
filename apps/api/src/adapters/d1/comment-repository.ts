import type {
  AdminComment,
  Comment,
  CommentStatus,
  NewComment,
  Page,
  PageQuery,
} from "@rjwilson/shared";
import { createCommentId } from "../../lib/comment-id.ts";
import { clampPageLimit } from "../../lib/comment-page.ts";
import type { CommentRepository } from "../../ports/repositories.ts";

const COLUMNS =
  "id, post_slug, parent_id, author_name, author_email, author_hash, body_md, body_html, status, flags, created_at, updated_at";

interface CommentRow {
  id: string;
  post_slug: string;
  parent_id: string | null;
  author_name: string;
  author_email: string | null;
  author_hash: string | null;
  body_md: string;
  body_html: string;
  status: CommentStatus;
  flags: string | null;
  created_at: string;
  updated_at: string | null;
}

export class D1CommentRepository implements CommentRepository {
  constructor(
    readonly db: D1Database,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async listApproved(
    postSlug: string,
    page: PageQuery,
  ): Promise<Page<Comment>> {
    const result = await this.listWhere(
      "post_slug = ? AND status = 'approved'",
      [postSlug],
      "asc",
      page,
    );
    return {
      nextCursor: result.nextCursor,
      items: result.items.map(toPublicComment),
    };
  }

  listByStatus(
    status: CommentStatus,
    page: PageQuery,
  ): Promise<Page<AdminComment>> {
    return this.listWhere("status = ?", [status], "desc", page);
  }

  async insert(input: NewComment): Promise<AdminComment> {
    const nowDate = this.clock();
    const now = nowDate.toISOString();
    const row: AdminComment = {
      id: createCommentId(nowDate.getTime()),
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
    await this.db
      .prepare(
        `INSERT INTO comments (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        row.id,
        row.postSlug,
        row.parentId,
        row.authorName,
        row.authorEmail,
        row.authorHash,
        row.bodyMd,
        row.bodyHtml,
        row.status,
        row.flags,
        row.createdAt,
        row.updatedAt,
      )
      .run();
    return row;
  }

  async setStatus(id: string, status: CommentStatus): Promise<boolean> {
    const result = await this.db
      .prepare("UPDATE comments SET status = ?, updated_at = ? WHERE id = ?")
      .bind(status, this.clock().toISOString(), id)
      .run();
    return (result.meta.changes ?? 0) > 0;
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.db
      .prepare("DELETE FROM comments WHERE id = ?")
      .bind(id)
      .run();
    return (result.meta.changes ?? 0) > 0;
  }

  private async listWhere(
    whereSql: string,
    whereBinds: unknown[],
    direction: "asc" | "desc",
    page: PageQuery,
  ): Promise<Page<AdminComment>> {
    const limit = clampPageLimit(page.limit);
    const order =
      direction === "asc"
        ? "created_at ASC, id ASC"
        : "created_at DESC, id DESC";
    const comparison = direction === "asc" ? ">" : "<";
    const cursor = page.cursor
      ? await this.db
          .prepare(
            `SELECT created_at, id FROM comments WHERE id = ? AND ${whereSql}`,
          )
          .bind(page.cursor, ...whereBinds)
          .first<{ created_at: string; id: string }>()
      : null;

    const selected = cursor
      ? await this.db
          .prepare(
            `SELECT ${COLUMNS} FROM comments WHERE ${whereSql} AND (created_at ${comparison} ? OR (created_at = ? AND id ${comparison} ?)) ORDER BY ${order} LIMIT ?`,
          )
          .bind(
            ...whereBinds,
            cursor.created_at,
            cursor.created_at,
            cursor.id,
            limit + 1,
          )
          .all<CommentRow>()
      : await this.db
          .prepare(
            `SELECT ${COLUMNS} FROM comments WHERE ${whereSql} ORDER BY ${order} LIMIT ?`,
          )
          .bind(...whereBinds, limit + 1)
          .all<CommentRow>();
    const rows = selected.results ?? [];
    const pageRows = rows.slice(0, limit);
    const hasMore = rows.length > limit;
    const last = pageRows.at(-1);
    return {
      items: pageRows.map(toAdminComment),
      nextCursor: hasMore && last ? last.id : null,
    };
  }
}

/** Deletes a small batch of spam older than `cutoffIso`. Pending comments stay queued. */
export async function purgeOldSpam(
  db: D1Database,
  cutoffIso: string,
  limit = 50,
): Promise<number> {
  const selected = await db
    .prepare(
      "SELECT id FROM comments WHERE status = 'spam' AND created_at < ? ORDER BY created_at ASC LIMIT ?",
    )
    .bind(cutoffIso, limit)
    .all<{ id: string }>();
  const ids = (selected.results ?? []).map((row) => row.id);
  if (ids.length === 0) return 0;
  await db.batch(
    ids.map((id) =>
      db
        .prepare("DELETE FROM comments WHERE id = ? AND status = 'spam'")
        .bind(id),
    ),
  );
  return ids.length;
}

function toAdminComment(row: CommentRow): AdminComment {
  return {
    id: row.id,
    postSlug: row.post_slug,
    parentId: row.parent_id,
    authorName: row.author_name,
    authorEmail: row.author_email,
    authorHash: row.author_hash,
    bodyMd: row.body_md,
    bodyHtml: row.body_html,
    status: row.status,
    flags: row.flags,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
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
