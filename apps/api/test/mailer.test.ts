import { describe, expect, it, vi } from "vitest";
import {
  MailDeliveryError,
  MemoryMailer,
  ResendMailer,
} from "../src/lib/mailer.ts";

const message = {
  from: "forms@rjwilson.dev",
  to: "ryan@rjwilson.dev",
  replyTo: "ada@example.com",
  subject: "Contact form: Hello",
  text: "Name: Ada\nEmail: ada@example.com\n\nHello there, this is plain.",
};

describe("MemoryMailer", () => {
  it("records the message and returns an id", async () => {
    const mailer = new MemoryMailer();
    await expect(mailer.send(message)).resolves.toEqual({ id: "memory-1" });
    expect(mailer.sent).toEqual([message]);
  });
});

describe("ResendMailer", () => {
  it("posts plain text to Resend and keeps the key off the body", async () => {
    const fetchImpl = vi.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        expect(String(_url)).toBe("https://api.resend.com/emails");
        expect(init?.method).toBe("POST");
        const headers = new Headers(init?.headers);
        expect(headers.get("Authorization")).toBe("Bearer re_test");
        const payload = JSON.parse(String(init?.body)) as Record<
          string,
          unknown
        >;
        expect(payload).toEqual({
          from: "forms@rjwilson.dev",
          to: ["ryan@rjwilson.dev"],
          reply_to: "ada@example.com",
          subject: "Contact form: Hello",
          text: message.text,
        });
        expect(payload).not.toHaveProperty("html");
        expect(JSON.stringify(payload)).not.toContain("re_test");
        return new Response(JSON.stringify({ id: "re_123" }), { status: 200 });
      },
    );
    const mailer = new ResendMailer("re_test", fetchImpl);
    await expect(mailer.send(message)).resolves.toEqual({ id: "re_123" });
  });

  it("refuses to call Resend without an API key", async () => {
    const fetchImpl = vi.fn();
    const mailer = new ResendMailer("", fetchImpl);
    await expect(mailer.send(message)).rejects.toThrow(
      "RESEND_API_KEY is not configured.",
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("surfaces the free-tier quota error without sending further detail", async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          statusCode: 429,
          name: "daily_quota_exceeded",
          message: "Daily email sending quota exceeded.",
        }),
        { status: 429 },
      );
    });
    const mailer = new ResendMailer("re_test", fetchImpl);
    await expect(mailer.send(message)).rejects.toMatchObject({
      name: "MailDeliveryError",
      status: 429,
      code: "daily_quota_exceeded",
      quotaExceeded: true,
      retryable: true,
    });
  });

  it("marks a rejected payload as not retryable", async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(JSON.stringify({ name: "validation_error" }), {
        status: 422,
      });
    });
    const error = await new ResendMailer("re_test", fetchImpl)
      .send(message)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(MailDeliveryError);
    expect(error).toMatchObject({
      status: 422,
      code: "validation_error",
      quotaExceeded: false,
      retryable: false,
    });
  });

  it("rejects a success body that has no id", async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(JSON.stringify({}), { status: 200 });
    });
    await expect(
      new ResendMailer("re_test", fetchImpl).send(message),
    ).rejects.toThrow("Resend response did not include an id.");
  });
});
