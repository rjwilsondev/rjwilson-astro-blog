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

interface ContactRow {
  id: string;
  name: string;
  email: string;
  subject: string | null;
  message: string;
  status: ContactStatus;
  email_status: EmailStatus;
  email_error: string | null;
  visitor_hash: string | null;
  created_at: string;
}

const COLUMNS = `id, name, email, subject, message, status, email_status, email_error, visitor_hash, created_at`;

function mapRow(row: ContactRow): ContactSubmission {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    subject: row.subject,
    message: row.message,
    status: row.status,
    emailStatus: row.email_status,
    emailError: row.email_error,
    visitorHash: row.visitor_hash,
    createdAt: row.created_at,
  };
}

export class D1ContactSubmissionRepository implements ContactSubmissionRepository {
  constructor(readonly db: D1Database) {}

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
    await this.db
      .prepare(
        `INSERT INTO contact_submissions (${COLUMNS})
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        row.id,
        row.name,
        row.email,
        row.subject,
        row.message,
        row.status,
        row.emailStatus,
        row.emailError,
        row.visitorHash,
        row.createdAt,
      )
      .run();
    return row;
  }

  async list(page: PageQuery): Promise<Page<ContactSubmission>> {
    const { results } = await this.db
      .prepare(
        `SELECT ${COLUMNS}
         FROM contact_submissions
         ORDER BY created_at DESC, id ASC`,
      )
      .all<ContactRow>();
    return pageById(results.map(mapRow), page);
  }

  async setStatus(id: string, status: ContactStatus): Promise<boolean> {
    const result = await this.db
      .prepare(`UPDATE contact_submissions SET status = ? WHERE id = ?`)
      .bind(status, id)
      .run();
    return result.meta.changes === 1;
  }

  async markEmailStatus(
    id: string,
    status: EmailStatus,
    error: string | null,
  ): Promise<boolean> {
    const result = await this.db
      .prepare(
        `UPDATE contact_submissions
         SET email_status = ?, email_error = ?
         WHERE id = ?`,
      )
      .bind(status, error, id)
      .run();
    return result.meta.changes === 1;
  }

  async listEmailQueue(limit: number): Promise<ContactSubmission[]> {
    const { results } = await this.db
      .prepare(
        `SELECT ${COLUMNS}
         FROM contact_submissions
         WHERE email_status IN ('pending', 'failed')
           AND (email_error IS NULL OR email_error NOT LIKE 'permanent:%')
         ORDER BY created_at ASC, id ASC
         LIMIT ?`,
      )
      .bind(queueLimit(limit))
      .all<ContactRow>();
    return results.map(mapRow);
  }

  async deleteCreatedBefore(createdBefore: string): Promise<number> {
    const result = await this.db
      .prepare(`DELETE FROM contact_submissions WHERE created_at < ?`)
      .bind(createdBefore)
      .run();
    return result.meta.changes;
  }
}
