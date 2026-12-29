import { createApp } from "./app.ts";
import { runScheduled } from "./scheduled.ts";

const app = createApp();

export { createApp } from "./app.ts";

export default {
  fetch(request, env, ctx) {
    return app.fetch(request, env, ctx);
  },
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runScheduled(controller, env));
  },
} satisfies ExportedHandler<Env>;
