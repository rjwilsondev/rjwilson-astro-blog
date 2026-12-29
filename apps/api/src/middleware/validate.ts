import { zValidator } from "@hono/zod-validator";
import type { ZodType } from "zod";
import type { FieldError } from "@rjwilson/shared";
import { errorBody } from "../lib/errors.ts";

interface IssueLike {
  path: PropertyKey[];
  message: string;
}

export function fieldErrors(issues: readonly IssueLike[]): FieldError[] {
  return issues.map((issue) => ({
    path: issue.path.length > 0 ? issue.path.map(String).join(".") : "(root)",
    message: issue.message,
  }));
}

export function jsonBody<T extends ZodType>(schema: T) {
  return zValidator("json", schema, (result, c) => {
    if (!result.success) {
      return c.json(
        errorBody(
          "validation_error",
          "Request validation failed.",
          fieldErrors(result.error.issues),
        ),
        400,
      );
    }
  });
}
