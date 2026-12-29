import { contactSubmissionSchema } from "@rjwilson/shared";
import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import { D1ContactSubmissionRepository } from "../adapters/d1/contact-repository.ts";
import {
  runContactMaintenance,
  submitContactMessage,
} from "../contact/service.ts";
import { ApiError } from "../lib/errors.ts";
import { NO_STORE } from "../lib/http.ts";
import { ResendMailer } from "../lib/mailer.ts";
import { repositories } from "../lib/repos.ts";
import { visitorKeyFromRequest } from "../lib/visitor.ts";
import { rateLimit } from "../middleware/ratelimit.ts";
import { assertTurnstile } from "../middleware/turnstile.ts";
import { jsonBody } from "../middleware/validate.ts";
import type { AppEnv } from "../types.ts";

const contactStatusSchema = z.object({
  status: z.enum(["new", "read", "archived", "spam"]),
});

function pageQuery(c: Context<AppEnv>): {
  limit: number;
  cursor: string | null;
} {
  const rawLimit = c.req.query("limit");
  const parsed = rawLimit ? Number(rawLimit) : 20;
  const cursor = c.req.query("cursor");
  return {
    limit: Number.isFinite(parsed) ? parsed : 20,
    cursor: cursor ? cursor : null,
  };
}

export const contactRoutes = new Hono<AppEnv>();

contactRoutes.post(
  "/contact",
  rateLimit("RL_WRITE"),
  jsonBody(contactSubmissionSchema),
  async (c) => {
    const repos = repositories(c);
    const body = c.req.valid("json");
    await assertTurnstile(c, body.turnstileToken);
    const visitor = await visitorKeyFromRequest(
      c.req.raw,
      c.env.VISITOR_HASH_SECRET,
    );
    const saved = await submitContactMessage({
      contact: repos.contact,
      mailer: new ResendMailer(c.env.RESEND_API_KEY),
      input: {
        name: body.name,
        email: body.email,
        subject: body.subject ?? null,
        message: body.message,
        visitorHash: visitor.key,
      },
    });
    c.header("Cache-Control", NO_STORE);
    return c.json({ ok: true as const, id: saved.id });
  },
);

contactRoutes.get("/admin/contact", rateLimit("RL_ADMIN"), async (c) => {
  const page = await repositories(c).contact.list(pageQuery(c));
  c.header("Cache-Control", NO_STORE);
  return c.json(page);
});

contactRoutes.patch(
  "/admin/contact/:id",
  rateLimit("RL_ADMIN"),
  jsonBody(contactStatusSchema),
  async (c) => {
    const id = c.req.param("id");
    const status = c.req.valid("json").status;
    const updated = await repositories(c).contact.setStatus(id, status);
    if (!updated) {
      throw new ApiError(404, "not_found", "Submission not found.");
    }
    c.header("Cache-Control", NO_STORE);
    return c.json({ ok: true as const, id, status });
  },
);

export async function contactScheduled(
  env: Env,
  event: ScheduledController,
): Promise<void> {
  if (!env.DB) return;
  await runContactMaintenance({
    contact: new D1ContactSubmissionRepository(env.DB),
    mailer: new ResendMailer(env.RESEND_API_KEY ?? ""),
    now: new Date(event.scheduledTime),
  });
}
