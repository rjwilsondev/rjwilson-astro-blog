export interface OutboundEmail {
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(message: OutboundEmail): Promise<{ id: string }>;
}

/** Records messages in memory. Contact tests use this instead of Resend. */
export class MemoryMailer implements Mailer {
  readonly sent: OutboundEmail[] = [];

  async send(message: OutboundEmail): Promise<{ id: string }> {
    this.sent.push(message);
    return { id: `memory-${this.sent.length}` };
  }
}

/**
 * HTTP failure from the mail provider. Contact retry reads `status` and `code`
 * and does not send again in the same run when the free-tier quota is spent.
 */
export class MailDeliveryError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(
      code
        ? `Resend request failed (${status}, ${code}).`
        : `Resend request failed (${status}).`,
    );
    this.name = "MailDeliveryError";
  }

  /** Resend returns 429 and does not queue once the daily or monthly cap is hit. */
  get quotaExceeded(): boolean {
    return (
      this.status === 429 ||
      this.code === "daily_quota_exceeded" ||
      this.code === "monthly_quota_exceeded"
    );
  }

  get retryable(): boolean {
    return this.quotaExceeded || this.status >= 500 || this.status === 408;
  }
}

/**
 * Thin Resend adapter. The contact feature owns when mail is sent and how
 * failures are retried. This class only performs the HTTP call.
 */
export class ResendMailer implements Mailer {
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async send(message: OutboundEmail): Promise<{ id: string }> {
    if (!this.apiKey) {
      throw new Error("RESEND_API_KEY is not configured.");
    }
    const payload: Record<string, unknown> = {
      from: message.from,
      to: [message.to],
      subject: message.subject,
      text: message.text,
    };
    if (message.replyTo) payload.reply_to = message.replyTo;
    const response = await this.fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      throw new MailDeliveryError(
        response.status,
        await readResendCode(response),
      );
    }
    const body = (await response.json()) as { id?: unknown };
    if (typeof body.id !== "string" || body.id.length === 0) {
      throw new Error("Resend response did not include an id.");
    }
    return { id: body.id };
  }
}

async function readResendCode(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { name?: unknown };
    return typeof body.name === "string" && body.name.length > 0
      ? body.name
      : null;
  } catch {
    return null;
  }
}
