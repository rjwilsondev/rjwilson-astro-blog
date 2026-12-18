import type {
  ContactStatus,
  ContactSubmission,
  EmailStatus,
  NewContactSubmission,
  Page,
  PageQuery,
} from "@rjwilson/shared";
import { createContactId } from "../contact-id.ts";
import { pageById, queueLimit } from "../contact-page.ts";
import { contactTime } from "../contact-time.ts";
import type { ContactSubmissionRepository } from "../../ports/repositories.ts";

function byNewest(left: ContactSubmission, right: ContactSubmission): number {
  const byTime = right.createdAt.localeCompare(left.createdAt);
  if (byTime !== 0) return byTime;
  return left.id.localeCompare(right.id);
}

function retryable(row: ContactSubmission): boolean {
  if (row.emailStatus !== "pending" && row.emailStatus !== "failed") {
    return false;
  }
  return !row.emailError?.startsWith("permanent:");
}

export class MemoryContactSubmissionRepository implements ContactSubmissionRepository {
  private readonly rows: ContactSubmission[] = [];

  async insert(input: NewContactSubmission): Promise<ContactSubmission> {
    const row: ContactSubmission = {
      id: createContactId(contactTime.now().getTime()),
      name: input.name,
      email: input.email,
      subject: input.subject ? input.subject : null,
      message: input.message,
      status: "new",
      emailStatus: "pending",
      emailError: null,
      visitorHash: input.visitorHash ?? null,
      createdAt: contactTime.now().toISOString(),
    };
    this.rows.push(row);
    return row;
  }

  async list(page: PageQuery): Promise<Page<ContactSubmission>> {
    return pageById([...this.rows].sort(byNewest), page);
  }

  async setStatus(id: string, status: ContactStatus): Promise<boolean> {
    const row = this.rows.find((item) => item.id === id);
    if (!row) return false;
    row.status = status;
    return true;
  }

  async markEmailStatus(
    id: string,
    status: EmailStatus,
    error: string | null,
  ): Promise<boolean> {
    const row = this.rows.find((item) => item.id === id);
    if (!row) return false;
    row.emailStatus = status;
    row.emailError = error;
    return true;
  }

  async listEmailQueue(limit: number): Promise<ContactSubmission[]> {
    return this.rows
      .filter(retryable)
      .sort((left, right) => {
        const byTime = left.createdAt.localeCompare(right.createdAt);
        if (byTime !== 0) return byTime;
        return left.id.localeCompare(right.id);
      })
      .slice(0, queueLimit(limit));
  }

  async deleteCreatedBefore(createdBefore: string): Promise<number> {
    const before = this.rows.length;
    const kept = this.rows.filter((row) => row.createdAt >= createdBefore);
    this.rows.splice(0, this.rows.length, ...kept);
    return before - kept.length;
  }
}
