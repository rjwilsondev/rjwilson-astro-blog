import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiErrorBody, ErrorCode, FieldError } from "@rjwilson/shared";
import type { AppEnv } from "../types.ts";

export class ApiError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: ErrorCode,
    message: string,
    readonly details?: FieldError[],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function errorBody(
  code: ErrorCode,
  message: string,
  details?: FieldError[],
): ApiErrorBody {
  const error: ApiErrorBody["error"] = { code, message };
  if (details && details.length > 0) {
    error.details = details;
  }
  return { error };
}

export function errorHandler(error: Error, c: Context<AppEnv>) {
  if (error instanceof ApiError) {
    if (error.status >= 500) {
      console.error(
        JSON.stringify({
          message: "request failed",
          code: error.code,
          status: error.status,
        }),
      );
    }
    return c.json(
      errorBody(error.code, error.message, error.details),
      error.status,
    );
  }
  if (error instanceof HTTPException) {
    const status = error.status as ContentfulStatusCode;
    if (status === 400) {
      return c.json(
        errorBody("validation_error", "Request validation failed."),
        400,
      );
    }
    const code: ErrorCode = status === 404 ? "not_found" : "bad_request";
    return c.json(errorBody(code, error.message), status);
  }
  console.error(
    JSON.stringify({
      message: "unhandled error",
      error: error instanceof Error ? error.message : "unknown",
    }),
  );
  return c.json(errorBody("internal_error", "Something went wrong."), 500);
}
