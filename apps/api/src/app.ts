import { Hono } from "hono";
import { createD1Repositories } from "./adapters/create-repositories.ts";
import { errorBody, errorHandler } from "./lib/errors.ts";
import { bodyLimitMiddleware } from "./middleware/body-limit.ts";
import { requireAccess } from "./middleware/access.ts";
import { corsMiddleware } from "./middleware/cors.ts";
import { mountApiRoutes } from "./routes/index.ts";
import type { AppEnv } from "./types.ts";

export function createApp(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.use("*", corsMiddleware());
  app.use("*", bodyLimitMiddleware());
  app.use("*", async (c, next) => {
    if (c.env.DB) {
      c.set("repos", createD1Repositories(c.env.DB));
    }
    await next();
  });
  app.use("/api/v1/admin/*", requireAccess());
  mountApiRoutes(app);
  app.notFound((c) => c.json(errorBody("not_found", "Not found."), 404));
  app.onError(errorHandler);
  return app;
}
