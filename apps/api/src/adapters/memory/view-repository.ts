import type { RecordView, ViewCount } from "@rjwilson/shared";
import type { ViewCounterRepository } from "../../ports/repositories.ts";

interface DailyUnique {
  postSlug: string;
  day: string;
  visitorHash: string;
}

export class MemoryViewCounterRepository implements ViewCounterRepository {
  private readonly totals = new Map<string, ViewCount>();
  private readonly daily: DailyUnique[] = [];

  async get(postSlug: string): Promise<ViewCount> {
    return this.totals.get(postSlug) ?? emptyCount(postSlug);
  }

  async getMany(postSlugs: string[]): Promise<ViewCount[]> {
    const counts: ViewCount[] = [];
    for (const postSlug of postSlugs) {
      counts.push(await this.get(postSlug));
    }
    return counts;
  }

  async record(input: RecordView): Promise<ViewCount> {
    const current = await this.get(input.postSlug);
    const next: ViewCount = {
      postSlug: input.postSlug,
      total: current.total + 1,
      uniqueTotal: current.uniqueTotal,
    };
    const seen = this.daily.some(
      (row) =>
        row.postSlug === input.postSlug &&
        row.day === input.utcDate &&
        row.visitorHash === input.visitorHash,
    );
    if (!seen) {
      this.daily.push({
        postSlug: input.postSlug,
        day: input.utcDate,
        visitorHash: input.visitorHash,
      });
      next.uniqueTotal += 1;
    }
    this.totals.set(input.postSlug, next);
    return next;
  }

  async purgeDailyUniquesBefore(utcDate: string): Promise<number> {
    const before = this.daily.length;
    const kept = this.daily.filter((row) => row.day >= utcDate);
    this.daily.length = 0;
    this.daily.push(...kept);
    return before - this.daily.length;
  }
}

function emptyCount(postSlug: string): ViewCount {
  return { postSlug, total: 0, uniqueTotal: 0 };
}
