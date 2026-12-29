import { VISITOR_ID_HEADER } from "@rjwilson/shared";
import { describe, expect, it } from "vitest";
import { visitorKeyFromRequest } from "../src/lib/visitor.ts";

const secret = "visitor-test-secret";
const visitorId = "6b9c1c3e-8f2a-4d5b-9c1e-2a4b6d8f0e12";

describe("visitorKeyFromRequest", () => {
  it("hashes the visitor header and ignores the address", async () => {
    const request = new Request(
      "https://api.rjwilson.dev/api/v1/views/welcome",
      {
        headers: {
          [VISITOR_ID_HEADER]: visitorId,
          "CF-Connecting-IP": "203.0.113.10",
          "User-Agent": "Test",
        },
      },
    );
    const otherAddress = new Request(
      "https://api.rjwilson.dev/api/v1/views/welcome",
      {
        headers: {
          [VISITOR_ID_HEADER]: visitorId,
          "CF-Connecting-IP": "198.51.100.4",
          "User-Agent": "Other",
        },
      },
    );
    const now = new Date("2026-12-18T15:00:00.000Z");
    const first = await visitorKeyFromRequest(request, secret, now);
    const second = await visitorKeyFromRequest(otherAddress, secret, now);
    expect(first.source).toBe("visitor");
    expect(first.key).toBe(second.key);
  });

  it("changes the fallback hash on the next UTC day", async () => {
    const request = new Request(
      "https://api.rjwilson.dev/api/v1/views/welcome",
      {
        headers: {
          "CF-Connecting-IP": "203.0.113.10",
          "User-Agent": "Test",
        },
      },
    );
    const today = await visitorKeyFromRequest(
      request,
      secret,
      new Date("2026-12-18T23:00:00.000Z"),
    );
    const tomorrow = await visitorKeyFromRequest(
      request,
      secret,
      new Date("2026-12-19T00:30:00.000Z"),
    );
    expect(today.source).toBe("fallback");
    expect(today.key).not.toBe(tomorrow.key);
  });

  it("fails closed when the hash secret is missing", async () => {
    const request = new Request(
      "https://api.rjwilson.dev/api/v1/views/welcome",
    );
    await expect(
      visitorKeyFromRequest(request, undefined),
    ).rejects.toMatchObject({
      code: "internal_error",
      status: 500,
    });
  });
});
