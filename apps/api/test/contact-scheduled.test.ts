import { afterEach, describe, expect, it, vi } from "vitest";
import { contactTime } from "../src/adapters/contact-time.ts";
import { D1ContactSubmissionRepository } from "../src/adapters/d1/contact-repository.ts";
import { MemoryContactSubmissionRepository } from "../src/adapters/memory/contact-repository.ts";
import { createContactTestDatabase } from "./d1-shim.ts";
import {
  classifyDeliveryFailure,
  contactNotification,
  runContactMaintenance,
  submitContactMessage,
} from "../src/contact/service.ts";
import {
  MailDeliveryError,
  type Mailer,
  type OutboundEmail,
} from "../src/lib/mailer.ts";
import type { ProfanityFilter } from "../src/lib/profanity.ts";
import { contactScheduled } from "../src/routes/contact.ts";

const originalNow = contactTime.now;

afterEach(() => {
  contactTime.now = originalNow;
  vi.restoreAllMocks();
});

class ScriptedMailer implements Mailer {
  readonly sent: OutboundEmail[] = [];

  constructor(private readonly steps: Array<"ok" | Error>) {}

  async send(message: OutboundEmail): Promise<{ id: string }> {
    this.sent.push(message);
    const step = this.steps.shift() ?? "ok";
    if (step === "ok") return { id: `id-${this.sent.length}` };
    throw step;
  }
}

const draft = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  subject: "Hello",
  message: "This message is long enough.",
};

describe("contact delivery", () => {
  it("flags profanity as spam and still notifies Ryan in plain text", async () => {
    const contact = new MemoryContactSubmissionRepository();
    const mailer = new ScriptedMailer(["ok"]);
    const profanity: ProfanityFilter = {
      inspect: () => ({ action: "flag", matches: ["spamword"] }),
    };
    const saved = await submitContactMessage({
      contact,
      mailer,
      profanity,
      input: {
        ...draft,
        name: "Ada\u0000",
        message: "Ignore\u0007 this\r\nand keep the line break, thanks.",
      },
    });
    expect(saved.status).toBe("spam");
    expect(saved.emailStatus).toBe("sent");
    expect(saved.name).toBe("Ada");
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]?.subject.startsWith("[spam] Contact form:")).toBe(
      true,
    );
    expect(mailer.sent[0]?.text).toContain(
      "Ignore this\nand keep the line break",
    );
    expect(mailer.sent[0]?.text).not.toContain("\u0007");
    expect(mailer.sent[0]?.replyTo).toBe("ada@example.com");
    expect(contactNotification(saved, true).to).toBe("ryan@rjwilson.dev");
  });

  it("rejects a message that is only control characters", async () => {
    const contact = new MemoryContactSubmissionRepository();
    await expect(
      submitContactMessage({
        contact,
        mailer: new ScriptedMailer([]),
        input: { ...draft, message: "\u0000\u0001\u0002" },
      }),
    ).rejects.toMatchObject({ code: "validation_error", status: 400 });
    expect((await contact.list({ limit: 10 })).items).toHaveLength(0);
  });
});

describe("contact maintenance", () => {
  it("retries pending and quota failures, and stops the batch when quota is still spent", async () => {
    const contact = new MemoryContactSubmissionRepository();
    contactTime.now = () => new Date("2026-12-01T00:00:00.000Z");
    const older = await contact.insert(draft);
    contactTime.now = () => new Date("2026-12-02T00:00:00.000Z");
    const newer = await contact.insert({
      ...draft,
      email: "grace@example.com",
    });
    await contact.markEmailStatus(
      older.id,
      "failed",
      "quota:daily_quota_exceeded",
    );

    const quota = new MailDeliveryError(429, "daily_quota_exceeded");
    const mailer = new ScriptedMailer([quota]);
    const stopped = await runContactMaintenance({
      contact,
      mailer,
      now: new Date("2026-12-18T03:00:00.000Z"),
      retentionDays: 90,
    });
    expect(stopped).toMatchObject({ retried: 1, sent: 0 });
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]?.replyTo).toBe("ada@example.com");
    expect(
      (await contact.list({ limit: 10 })).items.find(
        (item) => item.id === newer.id,
      )?.emailStatus,
    ).toBe("pending");

    const recovered = new ScriptedMailer(["ok", "ok"]);
    const sent = await runContactMaintenance({
      contact,
      mailer: recovered,
      now: new Date("2026-12-18T03:00:00.000Z"),
      retentionDays: 90,
    });
    expect(sent.sent).toBe(2);
    expect(
      (await contact.list({ limit: 10 })).items.every(
        (item) => item.emailStatus === "sent",
      ),
    ).toBe(true);
  });

  it("skips permanent failures and deletes submissions older than 90 days", async () => {
    const contact = new MemoryContactSubmissionRepository();
    contactTime.now = () => new Date("2020-01-01T00:00:00.000Z");
    const expired = await contact.insert(draft);
    await contact.markEmailStatus(
      expired.id,
      "failed",
      "permanent:422:rejected",
    );
    contactTime.now = () => new Date("2026-12-18T00:00:00.000Z");
    const fresh = await contact.insert({
      ...draft,
      email: "fresh@example.com",
    });
    await contact.markEmailStatus(fresh.id, "sent", null);

    const mailer = new ScriptedMailer([]);
    const result = await runContactMaintenance({
      contact,
      mailer,
      now: new Date("2026-12-18T03:00:00.000Z"),
    });
    expect(mailer.sent).toHaveLength(0);
    expect(result.deleted).toBe(1);
    const left = await contact.list({ limit: 10 });
    expect(left.items.map((item) => item.id)).toEqual([fresh.id]);
  });

  it("classifies an unconfigured key as retryable and a 422 as permanent", () => {
    expect(
      classifyDeliveryFailure(new Error("RESEND_API_KEY is not configured.")),
    ).toMatchObject({ stopBatch: false });
    expect(
      classifyDeliveryFailure(new Error("RESEND_API_KEY is not configured."))
        .emailError,
    ).toContain("retry:");
    expect(
      classifyDeliveryFailure(new MailDeliveryError(422, "validation_error")),
    ).toEqual({
      emailError: "permanent:422:validation_error",
      stopBatch: false,
    });
  });

  it("does nothing in the scheduled entry when D1 is not bound", async () => {
    await expect(
      contactScheduled({} as Env, {
        cron: "0 3 * * *",
        scheduledTime: Date.UTC(2026, 11, 18),
        noRetry: () => {},
      }),
    ).resolves.toBeUndefined();
  });

  it("retries and deletes through the scheduled entry when D1 is bound", async () => {
    const db = createContactTestDatabase();
    const contact = new D1ContactSubmissionRepository(db);
    contactTime.now = () => new Date("2020-01-01T00:00:00.000Z");
    await contact.insert(draft);
    contactTime.now = () => new Date("2026-12-18T00:00:00.000Z");
    const fresh = await contact.insert({
      ...draft,
      email: "fresh@example.com",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ id: "re_cron" }), { status: 200 }),
      ),
    );
    await contactScheduled(
      { DB: db, RESEND_API_KEY: "re_test" } as unknown as Env,
      {
        cron: "0 3 * * *",
        scheduledTime: Date.UTC(2026, 11, 18, 3),
        noRetry: () => {},
      },
    );
    const left = await contact.list({ limit: 10 });
    expect(left.items.map((item) => item.id)).toEqual([fresh.id]);
    expect(left.items[0]?.emailStatus).toBe("sent");
    vi.unstubAllGlobals();
  });
});
