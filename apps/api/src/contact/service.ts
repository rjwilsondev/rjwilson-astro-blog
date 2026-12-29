import type {
  ContactStatus,
  ContactSubmission,
  EmailStatus,
  FieldError,
} from "@rjwilson/shared";
import type { ContactSubmissionRepository } from "../ports/repositories.ts";
import { ApiError } from "../lib/errors.ts";
import {
  MailDeliveryError,
  type Mailer,
  type OutboundEmail,
} from "../lib/mailer.ts";
import {
  PassthroughProfanityFilter,
  type ProfanityFilter,
} from "../lib/profanity.ts";

/** Verified sending address. DNS for the domain is a production setup step. */
export const CONTACT_FROM = "forms@rjwilson.dev";

export const CONTACT_TO = "ryan@rjwilson.dev";

/** How long a stored submission stays in D1. The contact page states the same window. */
export const CONTACT_RETENTION_DAYS = 90;

/** One cron run stays small. Resend's free plan allows 100 emails per UTC day. */
export const CONTACT_EMAIL_BATCH = 20;

export interface ContactDraft {
  name: string;
  email: string;
  subject?: string | null;
  message: string;
  visitorHash?: string | null;
}

export function stripContactControls(
  value: string,
  multiline: boolean,
): string {
  const stripped = multiline
    ? value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    : value.replace(/[\u0000-\u001F\u007F]/g, "");
  return stripped.replace(/\r\n?/g, "\n").trim();
}

export function sanitizeContactDraft(input: ContactDraft): {
  name: string;
  email: string;
  subject: string | null;
  message: string;
  visitorHash: string | null;
} {
  const name = stripContactControls(input.name, false);
  const email = stripContactControls(input.email, false);
  const subject = stripContactControls(input.subject ?? "", false);
  const message = stripContactControls(input.message, true);
  const details: FieldError[] = [];
  if (name.length < 1 || name.length > 100) {
    details.push({ path: "name", message: "Enter your name." });
  }
  if (email.length < 3 || email.length > 254 || !email.includes("@")) {
    details.push({ path: "email", message: "Enter a valid email address." });
  }
  if (subject.length > 150) {
    details.push({
      path: "subject",
      message: "Subject must be 150 characters or fewer.",
    });
  }
  if (message.length < 10 || message.length > 5000) {
    details.push({
      path: "message",
      message: "Message must be between 10 and 5,000 characters.",
    });
  }
  if (details.length > 0) {
    throw new ApiError(
      400,
      "validation_error",
      "Request validation failed.",
      details,
    );
  }
  return {
    name,
    email,
    subject: subject.length > 0 ? subject : null,
    message,
    visitorHash: input.visitorHash ?? null,
  };
}

export function contactNotification(
  submission: Pick<ContactSubmission, "name" | "email" | "subject" | "message">,
  spam: boolean,
): OutboundEmail {
  const topic = submission.subject ?? `Message from ${submission.name}`;
  const prefix = spam ? "[spam] " : "";
  return {
    from: CONTACT_FROM,
    to: CONTACT_TO,
    replyTo: submission.email,
    subject: `${prefix}Contact form: ${topic}`.slice(0, 200),
    text: [
      `Name: ${submission.name}`,
      `Email: ${submission.email}`,
      `Subject: ${submission.subject ?? "(none)"}`,
      "",
      submission.message,
    ].join("\n"),
  };
}

export function classifyDeliveryFailure(error: unknown): {
  emailError: string;
  stopBatch: boolean;
} {
  if (error instanceof MailDeliveryError) {
    if (error.quotaExceeded) {
      return {
        emailError: `quota:${error.code ?? error.status}`,
        stopBatch: true,
      };
    }
    if (error.status === 400 || error.status === 404 || error.status === 422) {
      return {
        emailError: `permanent:${error.status}:${error.code ?? "rejected"}`,
        stopBatch: false,
      };
    }
    const stopBatch = error.status === 401 || error.status === 403;
    return {
      emailError: `retry:${error.status}:${error.code ?? "error"}`,
      stopBatch,
    };
  }
  const message = error instanceof Error ? error.message : "unknown";
  return {
    emailError: `retry:${message.replace(/[\r\n]+/g, " ").slice(0, 300)}`,
    stopBatch: false,
  };
}

async function rememberEmailStatus(
  contact: ContactSubmissionRepository,
  id: string,
  status: EmailStatus,
  error: string | null,
): Promise<void> {
  try {
    await contact.markEmailStatus(id, status, error);
  } catch (markError) {
    console.error(
      JSON.stringify({
        message: "contact email status update failed",
        id,
        error: markError instanceof Error ? markError.message : "unknown",
      }),
    );
  }
}

async function deliver(
  contact: ContactSubmissionRepository,
  mailer: Mailer,
  submission: ContactSubmission,
  spam: boolean,
): Promise<{ emailStatus: EmailStatus; emailError: string | null }> {
  try {
    await mailer.send(contactNotification(submission, spam));
    await rememberEmailStatus(contact, submission.id, "sent", null);
    return { emailStatus: "sent", emailError: null };
  } catch (error) {
    const failure = classifyDeliveryFailure(error);
    await rememberEmailStatus(
      contact,
      submission.id,
      "failed",
      failure.emailError,
    );
    console.error(
      JSON.stringify({
        message: "contact email failed",
        id: submission.id,
        emailError: failure.emailError,
      }),
    );
    return { emailStatus: "failed", emailError: failure.emailError };
  }
}

export async function submitContactMessage(deps: {
  contact: ContactSubmissionRepository;
  mailer: Mailer;
  profanity?: ProfanityFilter;
  input: ContactDraft;
}): Promise<ContactSubmission> {
  const draft = sanitizeContactDraft(deps.input);
  const filter = deps.profanity ?? new PassthroughProfanityFilter();
  const decision = filter.inspect(
    [draft.name, draft.subject ?? "", draft.message].join("\n"),
  );
  const spam = decision.action === "flag" || decision.action === "block";
  const inserted = await deps.contact.insert(draft);
  if (spam) {
    try {
      await deps.contact.setStatus(inserted.id, "spam");
    } catch (error) {
      console.error(
        JSON.stringify({
          message: "contact spam status update failed",
          id: inserted.id,
          error: error instanceof Error ? error.message : "unknown",
        }),
      );
    }
  }
  const delivery = await deliver(deps.contact, deps.mailer, inserted, spam);
  const status: ContactStatus = spam ? "spam" : inserted.status;
  return {
    ...inserted,
    status,
    emailStatus: delivery.emailStatus,
    emailError: delivery.emailError,
  };
}

export async function runContactMaintenance(deps: {
  contact: ContactSubmissionRepository;
  mailer: Mailer;
  now?: Date;
  batchSize?: number;
  retentionDays?: number;
}): Promise<{ retried: number; sent: number; deleted: number }> {
  const now = deps.now ?? new Date();
  const retentionDays = deps.retentionDays ?? CONTACT_RETENTION_DAYS;
  const queued = await deps.contact.listEmailQueue(
    deps.batchSize ?? CONTACT_EMAIL_BATCH,
  );
  let sent = 0;
  let retried = 0;
  for (const submission of queued) {
    retried += 1;
    try {
      await deps.mailer.send(
        contactNotification(submission, submission.status === "spam"),
      );
      await deps.contact.markEmailStatus(submission.id, "sent", null);
      sent += 1;
    } catch (error) {
      const failure = classifyDeliveryFailure(error);
      await deps.contact.markEmailStatus(
        submission.id,
        "failed",
        failure.emailError,
      );
      console.error(
        JSON.stringify({
          message: "contact email retry failed",
          id: submission.id,
          emailError: failure.emailError,
        }),
      );
      if (failure.stopBatch) break;
    }
  }

  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  if (Number.isNaN(cutoff.getTime())) {
    return { retried, sent, deleted: 0 };
  }
  const deleted = await deps.contact.deleteCreatedBefore(cutoff.toISOString());
  return { retried, sent, deleted };
}
