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
      throw new Error(`Resend request failed (${response.status}).`);
    }
    const body = (await response.json()) as { id?: unknown };
    if (typeof body.id !== "string" || body.id.length === 0) {
      throw new Error("Resend response did not include an id.");
    }
    return { id: body.id };
  }
}
