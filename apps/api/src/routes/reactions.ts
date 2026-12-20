import {
  postSlugSchema,
  reactionKindSchema,
  reactionTargetTypeSchema,
  reactionToggleSchema,
  type ReactionCount,
  type ReactionKind,
  type ReactionTargetType,
} from "@rjwilson/shared";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod";
import { errorBody } from "../lib/errors.ts";
import { NO_STORE } from "../lib/http.ts";
import { repositories } from "../lib/repos.ts";
import { visitorKeyFromRequest } from "../lib/visitor.ts";
import { rateLimit } from "../middleware/ratelimit.ts";
import { fieldErrors, jsonBody } from "../middleware/validate.ts";
import type { AppEnv } from "../types.ts";

const reactionKinds = reactionKindSchema.options;

/**
 * Query names follow the HLD (`target_type`, `target_id`).
 * The JSON body uses the camelCase `reactionToggleSchema`.
 * `comment` stays in the allowlist so hand-rolled comments can attach later.
 * Post ids must be collection slugs. Comment ids stay free-form.
 * Turnstile stays off: a reaction is one click, and the write limiter is the backstop.
 */
const reactionQuerySchema = z
  .object({
    target_type: reactionTargetTypeSchema,
    target_id: z.string().trim().min(1).max(120),
  })
  .superRefine((value, ctx) => {
    addPostSlugIssue(ctx, value.target_type, value.target_id, "target_id");
  });

const reactionWriteSchema = reactionToggleSchema.superRefine((value, ctx) => {
  addPostSlugIssue(ctx, value.targetType, value.targetId, "targetId");
});

export const reactionsRoutes = new Hono<AppEnv>();

reactionsRoutes.get("/reactions", async (c) => {
  const parsed = reactionQuerySchema.safeParse({
    target_type: c.req.query("target_type"),
    target_id: c.req.query("target_id"),
  });
  if (!parsed.success) {
    return c.json(
      errorBody(
        "validation_error",
        "Request validation failed.",
        fieldErrors(parsed.error.issues),
      ),
      400,
    );
  }
  const targetType = parsed.data.target_type;
  const targetId = parsed.data.target_id;
  const visitorHash = await visitorHashFrom(c);
  const repos = repositories(c);
  const [counts, active] = await Promise.all([
    repos.reactions.counts(targetType, targetId),
    repos.reactions.kindsForVisitor(targetType, targetId, visitorHash),
  ]);
  return jsonState(c, targetType, targetId, counts, active);
});

reactionsRoutes.post(
  "/reactions",
  rateLimit("RL_WRITE"),
  jsonBody(reactionWriteSchema),
  async (c) => {
    const body = c.req.valid("json");
    const visitorHash = await visitorHashFrom(c);
    const repos = repositories(c);
    const toggled = await repos.reactions.toggle({
      targetType: body.targetType,
      targetId: body.targetId,
      kind: body.kind,
      visitorHash,
    });
    const active = await repos.reactions.kindsForVisitor(
      body.targetType,
      body.targetId,
      visitorHash,
    );
    return jsonState(c, body.targetType, body.targetId, toggled.counts, active);
  },
);

export async function reactionsScheduled(
  _env: Env,
  _event: ScheduledController,
): Promise<void> {}

function jsonState(
  c: Context<AppEnv>,
  targetType: ReactionTargetType,
  targetId: string,
  counts: readonly ReactionCount[],
  active: readonly ReactionKind[],
): Response {
  c.header("Cache-Control", NO_STORE);
  return c.json({
    targetType,
    targetId,
    counts: withZeroCounts(counts),
    active: orderedActive(active),
  });
}

async function visitorHashFrom(c: Context<AppEnv>): Promise<string> {
  const visitor = await visitorKeyFromRequest(
    c.req.raw,
    c.env.VISITOR_HASH_SECRET,
  );
  return visitor.key;
}

function withZeroCounts(counts: readonly ReactionCount[]): ReactionCount[] {
  const totals = new Map(counts.map((row) => [row.kind, row.count]));
  return reactionKinds.map((kind) => ({
    kind,
    count: Math.max(0, totals.get(kind) ?? 0),
  }));
}

function orderedActive(kinds: readonly ReactionKind[]): ReactionKind[] {
  const selected = new Set(kinds);
  return reactionKinds.filter((kind) => selected.has(kind));
}

function addPostSlugIssue(
  ctx: z.RefinementCtx,
  targetType: ReactionTargetType,
  targetId: string,
  path: string,
): void {
  if (targetType !== "post") return;
  const parsed = postSlugSchema.safeParse(targetId);
  if (parsed.success) return;
  const message =
    parsed.error.issues[0]?.message ?? "Enter a lowercase post slug.";
  ctx.addIssue({ code: "custom", path: [path], message });
}
