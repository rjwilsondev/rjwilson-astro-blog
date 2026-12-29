import { describe, expect, it } from "vitest";
import { contactSubmissionSchema, postSlugSchema } from "../src/index.ts";

const validContact = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  subject: "Hello",
  message: "This message is long enough.",
  turnstileToken: "token",
};

describe("contactSubmissionSchema", () => {
  it("accepts a complete submission", () => {
    const parsed = contactSubmissionSchema.parse(validContact);
    expect(parsed.name).toBe("Ada Lovelace");
    expect(parsed.email).toBe("ada@example.com");
  });

  it("rejects a short message, a bad email, and a filled honeypot", () => {
    expect(
      contactSubmissionSchema.safeParse({
        ...validContact,
        message: "too short",
      }).success,
    ).toBe(false);
    expect(
      contactSubmissionSchema.safeParse({
        ...validContact,
        email: "not-an-email",
      }).success,
    ).toBe(false);
    expect(
      contactSubmissionSchema.safeParse({ ...validContact, honeypot: "spam" })
        .success,
    ).toBe(false);
  });
});

describe("postSlugSchema", () => {
  it("accepts a blog collection id and rejects a path", () => {
    expect(postSlugSchema.parse("welcome-to-my-blog")).toBe(
      "welcome-to-my-blog",
    );
    expect(postSlugSchema.safeParse("../etc").success).toBe(false);
    expect(postSlugSchema.safeParse("Hello").success).toBe(false);
  });
});
