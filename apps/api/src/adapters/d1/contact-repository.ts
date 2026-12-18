import type {
  ContactStatus,
  ContactSubmission,
  EmailStatus,
  NewContactSubmission,
  Page,
  PageQuery,
} from "@rjwilson/shared";
import type { ContactSubmissionRepository } from "../../ports/repositories.ts";
import { pendingMethod } from "./pending.ts";

export class D1ContactSubmissionRepository implements ContactSubmissionRepository {
  constructor(readonly db: D1Database) {}

  insert(input: NewContactSubmission): Promise<ContactSubmission> {
    void input;
    return pendingMethod("contact", "insert")();
  }

  list(page: PageQuery): Promise<Page<ContactSubmission>> {
    void page;
    return pendingMethod("contact", "list")();
  }

  setStatus(id: string, status: ContactStatus): Promise<boolean> {
    void id;
    void status;
    return pendingMethod("contact", "setStatus")();
  }

  markEmailStatus(
    id: string,
    status: EmailStatus,
    error: string | null,
  ): Promise<boolean> {
    void id;
    void status;
    void error;
    return pendingMethod("contact", "markEmailStatus")();
  }
}
