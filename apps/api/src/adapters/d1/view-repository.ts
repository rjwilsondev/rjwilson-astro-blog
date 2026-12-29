import type { RecordView, ViewCount } from "@rjwilson/shared";
import type { ViewCounterRepository } from "../../ports/repositories.ts";
import { pendingMethod } from "./pending.ts";

export class D1ViewCounterRepository implements ViewCounterRepository {
  constructor(readonly db: D1Database) {}

  get(postSlug: string): Promise<ViewCount> {
    void postSlug;
    return pendingMethod("views", "get")();
  }

  getMany(postSlugs: string[]): Promise<ViewCount[]> {
    void postSlugs;
    return pendingMethod("views", "getMany")();
  }

  record(input: RecordView): Promise<ViewCount> {
    void input;
    return pendingMethod("views", "record")();
  }

  purgeDailyUniquesBefore(utcDate: string): Promise<number> {
    void utcDate;
    return pendingMethod("views", "purgeDailyUniquesBefore")();
  }
}
