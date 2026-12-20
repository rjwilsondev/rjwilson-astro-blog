import { cors } from "hono/cors";
import { TURNSTILE_TOKEN_HEADER, VISITOR_ID_HEADER } from "@rjwilson/shared";

export const LOCAL_DEV_ORIGINS = [
  "http://localhost:4321",
  "http://127.0.0.1:4321",
  "http://localhost:8787",
  "http://127.0.0.1:8787",
];

export function allowedOrigins(configured: string | undefined): string[] {
  const fromEnv = (configured ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
  return [...new Set(fromEnv)];
}

export function corsMiddleware() {
  return cors({
    origin: (origin, c) => {
      const allow = new Set(allowedOrigins(c.env.ALLOWED_ORIGINS));
      if (c.env.ENVIRONMENT === "development") {
        for (const local of LOCAL_DEV_ORIGINS) allow.add(local);
      }
      return allow.has(origin) ? origin : null;
    },
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", VISITOR_ID_HEADER, TURNSTILE_TOKEN_HEADER],
    maxAge: 86_400,
    credentials: false,
  });
}
