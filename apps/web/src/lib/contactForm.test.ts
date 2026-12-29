import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  contactSubmitUrl,
  messageForContactFailure,
  resolveContactApiBase,
  submitContactRequest,
  validateContactFields,
  type ContactFieldValues,
} from "./contactForm.ts";

const values: ContactFieldValues = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  subject: "Hello",
  message: "This message is long enough.",
  honeypot: "",
};

describe("resolveContactApiBase", () => {
  it("uses the production API when the variable is unset", () => {
    assert.equal(resolveContactApiBase(undefined), "https://api.rjwilson.dev");
    assert.equal(resolveContactApiBase(null), "https://api.rjwilson.dev");
  });

  it("treats an empty or invalid value as unconfigured", () => {
    assert.equal(resolveContactApiBase(""), null);
    assert.equal(resolveContactApiBase("   "), null);
    assert.equal(resolveContactApiBase("not a url"), null);
    assert.equal(resolveContactApiBase("ftp://files.example"), null);
  });

  it("keeps a local dev origin and drops a trailing slash", () => {
    assert.equal(
      resolveContactApiBase("http://localhost:8787/"),
      "http://localhost:8787",
    );
    assert.equal(
      contactSubmitUrl("http://localhost:8787"),
      "http://localhost:8787/api/v1/contact",
    );
    assert.equal(
      contactSubmitUrl("http://localhost:8787/api/v1/"),
      "http://localhost:8787/api/v1/contact",
    );
  });
});

describe("validateContactFields", () => {
  it("accepts a complete submission", () => {
    assert.deepEqual(validateContactFields(values), []);
  });

  it("reports each invalid field and a filled honeypot", () => {
    const errors = validateContactFields({
      name: "",
      email: "nope",
      subject: "x".repeat(151),
      message: "short",
      honeypot: "bot",
    });
    assert.deepEqual(
      errors.map((error) => error.path),
      ["name", "email", "subject", "message", "form"],
    );
  });
});

describe("submitContactRequest", () => {
  it("does not call the network when the API base is unconfigured", async () => {
    let called = false;
    const result = await submitContactRequest({
      apiBase: null,
      values,
      turnstileToken: "token",
      fetchImpl: async () => {
        called = true;
        return new Response(null);
      },
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.match(result.message, /not configured/);
      assert.match(result.message, /ryan@rjwilson.dev/);
    }
    assert.equal(called, false);
  });

  it("shows field errors without a request", async () => {
    let called = false;
    const result = await submitContactRequest({
      apiBase: "http://localhost:8787",
      values: { ...values, message: "short" },
      turnstileToken: "token",
      fetchImpl: async () => {
        called = true;
        return new Response(null);
      },
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.fieldErrors[0]?.path, "message");
      assert.match(result.message, /highlighted fields/);
    }
    assert.equal(called, false);
  });

  it("asks for the bot check when the Turnstile token is missing", async () => {
    const result = await submitContactRequest({
      apiBase: "http://localhost:8787",
      values,
      turnstileToken: " ",
      fetchImpl: async () => {
        throw new Error("should not fetch");
      },
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.message, /bot check/);
  });

  it("posts JSON and reports success", async () => {
    const result = await submitContactRequest({
      apiBase: "http://127.0.0.1:8787",
      values,
      turnstileToken: "token",
      storage: null,
      fetchImpl: async (input, init) => {
        assert.equal(String(input), "http://127.0.0.1:8787/api/v1/contact");
        assert.equal(init?.method, "POST");
        const body = JSON.parse(String(init?.body)) as {
          turnstileToken: string;
          honeypot: string;
          subject: string;
        };
        assert.equal(body.turnstileToken, "token");
        assert.equal(body.honeypot, "");
        assert.equal(body.subject, "Hello");
        return new Response(JSON.stringify({ ok: true, id: "01H" }), {
          status: 200,
        });
      },
    });
    assert.deepEqual(result, { ok: true, id: "01H" });
  });

  it("maps rate limit, Turnstile, and network failures to clear messages", async () => {
    const limited = await submitContactRequest({
      apiBase: "https://api.rjwilson.dev",
      values,
      turnstileToken: "token",
      storage: null,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            error: { code: "rate_limited", message: "Too many requests." },
          }),
          { status: 429 },
        ),
    });
    assert.equal(limited.ok, false);
    if (!limited.ok) {
      assert.equal(
        limited.message,
        messageForContactFailure(429, "rate_limited"),
      );
      assert.match(limited.message, /Wait a minute/);
    }

    const bot = await submitContactRequest({
      apiBase: "https://api.rjwilson.dev",
      values,
      turnstileToken: "token",
      storage: null,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            error: {
              code: "turnstile_failed",
              message: "Bot verification failed.",
            },
          }),
          { status: 403 },
        ),
    });
    assert.equal(bot.ok, false);
    if (!bot.ok) assert.match(bot.message, /Bot verification failed/);

    const offline = await submitContactRequest({
      apiBase: "http://localhost:8787",
      values,
      turnstileToken: "token",
      storage: null,
      fetchImpl: async () => {
        throw new Error("connection refused");
      },
    });
    assert.equal(offline.ok, false);
    if (!offline.ok) {
      assert.equal(offline.status, 0);
      assert.match(offline.message, /Could not reach the server/);
    }
  });

  it("hides a honeypot validation detail from the field list", async () => {
    const result = await submitContactRequest({
      apiBase: "https://api.rjwilson.dev",
      values,
      turnstileToken: "token",
      storage: null,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            error: {
              code: "validation_error",
              message: "Request validation failed.",
              details: [{ path: "honeypot", message: "Too big" }],
            },
          }),
          { status: 400 },
        ),
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.message, "The form could not be sent.");
      assert.equal(result.fieldErrors[0]?.path, "form");
    }
  });
});
