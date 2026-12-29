import { describe, expect, it } from "vitest";
import { runScheduled, scheduledJobs } from "../src/scheduled.ts";

describe("scheduled handler", () => {
  it("runs the daily stub for every feature", async () => {
    expect(scheduledJobs).toHaveLength(4);
    await expect(
      runScheduled(
        {
          cron: "0 3 * * *",
          scheduledTime: Date.UTC(2026, 11, 18),
          noRetry: () => {},
        },
        {} as Env,
      ),
    ).resolves.toBeUndefined();
  });
});
