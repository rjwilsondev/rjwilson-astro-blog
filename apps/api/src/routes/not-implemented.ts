import { ApiError } from "../lib/errors.ts";

export function notImplemented(feature: string): never {
  throw new ApiError(
    501,
    "not_implemented",
    `${feature} is not implemented yet.`,
  );
}
