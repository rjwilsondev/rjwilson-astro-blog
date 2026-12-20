import {
  VISITOR_ID_HEADER,
  hashVisitorKey,
  utcDateString,
  type VisitorKey,
} from "@rjwilson/shared";
import { ApiError } from "./errors.ts";

export async function visitorKeyFromRequest(
  request: Request,
  secret: string | undefined,
  now: Date = new Date(),
): Promise<VisitorKey> {
  if (!secret) {
    throw new ApiError(
      500,
      "internal_error",
      "Visitor hashing is not configured.",
    );
  }
  return hashVisitorKey({
    secret,
    visitorId: request.headers.get(VISITOR_ID_HEADER),
    ip: request.headers.get("cf-connecting-ip"),
    userAgent: request.headers.get("user-agent"),
    utcDate: utcDateString(now),
  });
}
