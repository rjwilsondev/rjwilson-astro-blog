import { commentsScheduled } from "./routes/comments.ts";
import { contactScheduled } from "./routes/contact.ts";
import { reactionsScheduled } from "./routes/reactions.ts";
import { viewsScheduled } from "./routes/views.ts";

export type ScheduledJob = (
  env: Env,
  event: ScheduledController,
) => Promise<void>;

/** One entry per feature. A feature branch fills its own function and leaves this list alone. */
export const scheduledJobs: ScheduledJob[] = [
  commentsScheduled,
  contactScheduled,
  reactionsScheduled,
  viewsScheduled,
];

export async function runScheduled(
  event: ScheduledController,
  env: Env,
): Promise<void> {
  console.log(
    JSON.stringify({
      message: "scheduled run",
      cron: event.cron,
      scheduledTime: event.scheduledTime,
    }),
  );
  for (const job of scheduledJobs) {
    await job(env, event);
  }
}
