import { bodyLimit } from "hono/body-limit";
import { errorBody } from "../lib/errors.ts";
import { MAX_BODY_BYTES } from "../lib/http.ts";

export function bodyLimitMiddleware() {
  return bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) =>
      c.json(
        errorBody("payload_too_large", "Request body exceeds 16 KB."),
        413,
      ),
  });
}
