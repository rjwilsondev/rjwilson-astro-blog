import { describe, expect, it, vi } from "vitest";
import { verifyTurnstileToken } from "../src/middleware/turnstile.ts";

function fetchJson(body: unknown, status = 200): typeof fetch {
  return vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
  ) as unknown as typeof fetch;
}

describe("verifyTurnstileToken", () => {
  it("posts the token to Siteverify and accepts success", async () => {
    const fetchImpl = vi.fn(
      async (_url: RequestInfo | URL, init?: RequestInit) => {
        const params = new URLSearchParams(String(init?.body));
        expect(params.get("secret")).toBe("secret");
        expect(params.get("response")).toBe("token");
        expect(params.get("remoteip")).toBe("203.0.113.8");
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      },
    );
    const result = await verifyTurnstileToken({
      token: "token",
      secret: "secret",
      remoteIp: "203.0.113.8",
      fetchImpl,
    });
    expect(result).toEqual({ ok: true, reason: "ok" });
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
  });

  it("reports a rejected token", async () => {
    const result = await verifyTurnstileToken({
      token: "token",
      secret: "secret",
      fetchImpl: fetchJson({
        success: false,
        "error-codes": ["invalid-input-response"],
      }),
    });
    expect(result).toEqual({ ok: false, reason: "rejected" });
  });

  it("reports a missing token and a missing secret without calling Siteverify", async () => {
    const fetchImpl = vi.fn();
    expect(
      await verifyTurnstileToken({ token: " ", secret: "secret", fetchImpl }),
    ).toEqual({ ok: false, reason: "missing_token" });
    expect(
      await verifyTurnstileToken({ token: "token", secret: "", fetchImpl }),
    ).toEqual({ ok: false, reason: "missing_secret" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports an unreachable Siteverify endpoint", async () => {
    const result = await verifyTurnstileToken({
      token: "token",
      secret: "secret",
      fetchImpl: vi.fn(async () => {
        throw new Error("network");
      }) as unknown as typeof fetch,
    });
    expect(result).toEqual({ ok: false, reason: "unavailable" });
  });
});
