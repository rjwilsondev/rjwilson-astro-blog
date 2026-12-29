import { z } from "zod";
import { errorCodes } from "./errors.ts";

/** Blog collection id. This is the key shared by comments, reactions, and views. */
export const postSlugSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Enter a lowercase post slug.")
  .max(120);

export const healthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.literal("rjwilson-api"),
});

export const fieldErrorSchema = z.object({
  path: z.string(),
  message: z.string(),
});

export const apiErrorSchema = z.object({
  error: z.object({
    code: z.enum(errorCodes),
    message: z.string().min(1),
    details: z.array(fieldErrorSchema).optional(),
  }),
});

const emailSchema = z
  .string()
  .trim()
  .max(254)
  .email("Enter a valid email address.");

/** Empty honeypot. Clients render this field off-screen and people leave it blank. */
const honeypotSchema = z.string().max(0).optional();

export const contactSubmissionSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: emailSchema,
  subject: z.string().trim().max(150).optional(),
  message: z.string().trim().min(10).max(5000),
  honeypot: honeypotSchema,
  turnstileToken: z.string().trim().min(1),
});

export const newCommentSchema = z.object({
  authorName: z.string().trim().min(1).max(80),
  authorEmail: emailSchema.optional(),
  body: z.string().trim().min(1).max(5000),
  parentId: z.string().trim().min(1).max(64).optional(),
  honeypot: honeypotSchema,
  turnstileToken: z.string().trim().min(1),
});

export const reactionKindSchema = z.enum([
  "like",
  "love",
  "celebrate",
  "insight",
]);

export const reactionTargetTypeSchema = z.enum(["post", "comment"]);

export const reactionToggleSchema = z.object({
  targetType: reactionTargetTypeSchema,
  targetId: z.string().trim().min(1).max(120),
  kind: reactionKindSchema,
});

export type ContactSubmissionInput = z.infer<typeof contactSubmissionSchema>;
export type NewCommentInput = z.infer<typeof newCommentSchema>;
export type ReactionToggleInput = z.infer<typeof reactionToggleSchema>;
export type HealthResponse = z.infer<typeof healthResponseSchema>;
