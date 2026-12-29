import type {
  ContactStatus,
  ContactSubmission,
  EmailStatus,
  NewContactSubmission,
  Page,
  PageQuery,
} from "@rjwilson/shared";
import { paginate } from "../../lib/page.ts";
import type { ContactSubmissionRepository } from "../../ports/repositories.ts";

export class MemoryContactSubmissionRepository implements ContactSubmissionRepository {
  private readonly rows: ContactSubmission[] = [];

  async insert(input: NewContactSubmission): Promise<ContactSubmission> {
    const row: ContactSubmission = {
      id: crypto.randomUUID(),
      name: input.name,
      email: input.email,
      subject: input.subject ? input.subject : null,
      message: input.message,
      status: "new",
      emailStatus: "pending",
      emailError: null,
      visitorHash: input.visitorHash ?? null,
      createdAt: new Date().toISOString(),
    };
    this.rows.push(row);
    return row;
  }

  async list(page: PageQuery): Promise<Page<ContactSubmission>> {
    const newest = [...this.rows].sort((left, right) =>
      right.createdAt.localeCompare(left.createdAt),
    );
    return paginate(newest, page);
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
}
