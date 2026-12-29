import { TURNSTILE_TOKEN_HEADER } from "@rjwilson/shared";
import type { Context } from "hono";
import { ApiError } from "../lib/errors.ts";
import type { AppEnv } from "../types.ts";

const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export interface TurnstileResult {
  ok: boolean;
  reason:
    "ok" | "missing_token" | "missing_secret" | "rejected" | "unavailable";
}

export async function verifyTurnstileToken(options: {
  token: string | undefined | null;
  secret: string | undefined | null;
  remoteIp?: string | undefined;
  fetchImpl?: typeof fetch;
}): Promise<TurnstileResult> {
  const token = options.token?.trim() ?? "";
  const secret = options.secret?.trim() ?? "";
  if (!token) return { ok: false, reason: "missing_token" };
  if (!secret) return { ok: false, reason: "missing_secret" };
  const body = new URLSearchParams({ secret, response: token });
  if (options.remoteIp) body.set("remoteip", options.remoteIp);
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
  } catch {
    return { ok: false, reason: "unavailable" };
  }
  if (!response.ok) return { ok: false, reason: "unavailable" };
  let payload: { success?: boolean };
  try {
    payload = (await response.json()) as { success?: boolean };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
  return payload.success === true
    ? { ok: true, reason: "ok" }
    : { ok: false, reason: "rejected" };
}

export async function assertTurnstile(
  c: Context<AppEnv>,
  token?: string | null,
): Promise<void> {
  const presented = token ?? c.req.header(TURNSTILE_TOKEN_HEADER);
  const result = await verifyTurnstileToken({
    token: presented,
    secret: c.env.TURNSTILE_SECRET_KEY,
    remoteIp: c.req.header("cf-connecting-ip") ?? undefined,
  });
  if (result.reason === "missing_secret" || result.reason === "unavailable") {
    throw new ApiError(
      500,
      "internal_error",
      "Bot verification is unavailable.",
    );
  }
  if (!result.ok) {
    throw new ApiError(403, "turnstile_failed", "Bot verification failed.");
  }
}
