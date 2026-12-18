import {
  newCommentSchema,
  postSlugSchema,
  type AdminComment,
  type Comment,
  type CommentStatus,
} from "@rjwilson/shared";
import type { Context } from "hono";
import { Hono } from "hono";
import { purgeOldSpam } from "../adapters/d1/comment-repository.ts";
import {
  CommentBodyError,
  assertLinkLimit,
  renderCommentMarkdown,
} from "../lib/comment-body.ts";
import { ApiError } from "../lib/errors.ts";
import { NO_STORE, PUBLIC_CACHE_CONTROL } from "../lib/http.ts";
import { readPageQuery } from "../lib/comment-page.ts";
import {
  WordListProfanityFilter,
  type ProfanityAction,
  type ProfanityDecision,
} from "../lib/profanity.ts";
import { repositories } from "../lib/repos.ts";
import { visitorKeyFromRequest } from "../lib/visitor.ts";
import { rateLimit } from "../middleware/ratelimit.ts";
import { assertTurnstile } from "../middleware/turnstile.ts";
import { fieldErrors, jsonBody } from "../middleware/validate.ts";
import type { CommentRepository } from "../ports/repositories.ts";
import type { AppEnv } from "../types.ts";

const profanity = new WordListProfanityFilter();
const STATUSES = ["pending", "approved", "hidden", "spam"] as const;
const SPAM_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export const commentsRoutes = new Hono<AppEnv>();

commentsRoutes.get("/posts/:slug/comments", async (c) => {
  const slug = readSlug(c.req.param("slug"));
  const page = await repositories(c).comments.listApproved(
    slug,
    readPageQuery({
      limit: c.req.query("limit"),
      cursor: c.req.query("cursor"),
    }),
  );
  return c.json(page, 200, { "cache-control": PUBLIC_CACHE_CONTROL });
});

commentsRoutes.post(
  "/posts/:slug/comments",
  rateLimit("RL_WRITE"),
  jsonBody(newCommentSchema),
  async (c) => {
    const slug = readSlug(c.req.param("slug"));
    const input = c.req.valid("json");
    const authorName = input.authorName.replace(/[\r\n\t]+/g, " ").trim();
    try {
      assertLinkLimit(`${authorName}\n${input.body}`);
    } catch (error) {
      if (error instanceof CommentBodyError) {
        throw new ApiError(400, "bad_request", error.message);
      }
      throw error;
    }

    await assertTurnstile(c, input.turnstileToken);

    const decision = combine(
      profanity.inspect(authorName),
      profanity.inspect(input.body),
    );
    if (decision.action === "block") {
      throw new ApiError(400, "bad_request", "That comment can't be posted.");
    }

    const comments = repositories(c).comments;
    const parentId = await resolveParent(comments, slug, input.parentId);
    const visitor = await visitorKeyFromRequest(
      c.req.raw,
      c.env.VISITOR_HASH_SECRET,
    );
    const created = await comments.insert({
      postSlug: slug,
      parentId,
      authorName,
      authorEmail: input.authorEmail ?? null,
      authorHash: visitor.key,
      bodyMd: input.body,
      bodyHtml: renderCommentMarkdown(input.body),
      status: "pending",
      flags: decision.action === "flag" ? decision.matches.join(",") : null,
    });
    return c.json(toPublicComment(created), 201, { "cache-control": NO_STORE });
  },
);

commentsRoutes.get("/admin/comments", rateLimit("RL_ADMIN"), async (c) => {
  const status = readStatus(c.req.query("status") ?? "pending");
  const page = await repositories(c).comments.listByStatus(
    status,
    readPageQuery({
      limit: c.req.query("limit"),
      cursor: c.req.query("cursor"),
    }),
  );
  return c.json(page, 200, { "cache-control": NO_STORE });
});

commentsRoutes.patch(
  "/admin/comments/:id",
  rateLimit("RL_ADMIN"),
  async (c) => {
    const id = readId(c.req.param("id"));
    const status = await readStatusBody(c);
    const updated = await repositories(c).comments.setStatus(id, status);
    if (!updated) {
      throw new ApiError(404, "not_found", "Comment not found.");
    }
    return c.json({ id, status }, 200, { "cache-control": NO_STORE });
  },
);

commentsRoutes.delete(
  "/admin/comments/:id",
  rateLimit("RL_ADMIN"),
  async (c) => {
    const id = readId(c.req.param("id"));
    const deleted = await repositories(c).comments.delete(id);
    if (!deleted) {
      throw new ApiError(404, "not_found", "Comment not found.");
    }
    return c.json({ id, deleted: true }, 200, { "cache-control": NO_STORE });
  },
);

export async function commentsScheduled(
  env: Env,
  event: ScheduledController,
): Promise<void> {
  if (!env.DB) return;
  const cutoff = new Date(
    event.scheduledTime - SPAM_RETENTION_MS,
  ).toISOString();
  await purgeOldSpam(env.DB, cutoff, 50);
}

function readSlug(value: string): string {
  const parsed = postSlugSchema.safeParse(value);
  if (!parsed.success) {
    throw new ApiError(
      400,
      "validation_error",
      "Request validation failed.",
      fieldErrors(parsed.error.issues),
    );
  }
  return parsed.data;
}

function readId(value: string): string {
  const id = value.trim();
  if (!id || id.length > 64) {
    throw new ApiError(404, "not_found", "Comment not found.");
  }
  return id;
}

function readStatus(value: string): CommentStatus {
  if ((STATUSES as readonly string[]).includes(value)) {
    return value as CommentStatus;
  }
  throw new ApiError(400, "validation_error", "Request validation failed.", [
    {
      path: "status",
      message: "Status must be pending, approved, hidden, or spam.",
    },
  ]);
}

async function readStatusBody(c: Context<AppEnv>): Promise<CommentStatus> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new ApiError(400, "validation_error", "Request validation failed.");
  }
  if (!body || typeof body !== "object" || !("status" in body)) {
    throw new ApiError(400, "validation_error", "Request validation failed.", [
      { path: "status", message: "Choose a status." },
    ]);
  }
  const status = (body as { status?: unknown }).status;
  if (typeof status !== "string") {
    throw new ApiError(400, "validation_error", "Request validation failed.", [
      { path: "status", message: "Choose a status." },
    ]);
  }
  return readStatus(status);
}

async function resolveParent(
  comments: CommentRepository,
  postSlug: string,
  parentId: string | undefined,
): Promise<string | null> {
  if (!parentId) return null;
  let cursor: string | null = null;
  for (let pageNumber = 0; pageNumber < 20; pageNumber += 1) {
    const page = await comments.listApproved(postSlug, {
      limit: 50,
      cursor,
    });
    const parent = page.items.find((item) => item.id === parentId);
    if (parent) {
      if (parent.parentId) {
        throw new ApiError(
          400,
          "bad_request",
          "Replies can only go one level deep.",
        );
      }
      return parent.id;
    }
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  throw new ApiError(400, "bad_request", "Reply to a comment on this post.");
}

function combine(
  left: ProfanityDecision,
  right: ProfanityDecision,
): ProfanityDecision {
  const action = worst(left.action, right.action);
  const matches =
    action === "block"
      ? unique([
          ...(left.action === "block" ? left.matches : []),
          ...(right.action === "block" ? right.matches : []),
        ])
      : action === "flag"
        ? unique([
            ...(left.action === "flag" ? left.matches : []),
            ...(right.action === "flag" ? right.matches : []),
          ])
        : [];
  return { action, matches };
}

function worst(left: ProfanityAction, right: ProfanityAction): ProfanityAction {
  if (left === "block" || right === "block") return "block";
  if (left === "flag" || right === "flag") return "flag";
  return "allow";
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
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
