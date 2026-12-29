import { exportJWK, generateKeyPair, SignJWT } from "jose";
import type { CryptoKey, JWK } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.ts";
import {
  AccessJwtError,
  clearAccessJwksCache,
  devAccessBypass,
  verifyAccessJwt,
} from "../src/middleware/access.ts";
import { testEnv } from "./env.ts";

const team = "team.cloudflareaccess.com";
const aud = "aud-tag";

async function keyPair(): Promise<{
  privateKey: CryptoKey;
  jwk: JWK;
}> {
  const generated = await generateKeyPair("RS256", { extractable: true });
  const jwk = await exportJWK(generated.publicKey);
  jwk.kid = "test-key";
  jwk.alg = "RS256";
  jwk.use = "sig";
  return { privateKey: generated.privateKey, jwk };
}

async function sign(
  privateKey: CryptoKey,
  claims: { issuer?: string; audience?: string; expiresIn?: string | number },
): Promise<string> {
  return new SignJWT({ email: "ryan@rjwilson.dev" })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer(claims.issuer ?? `https://${team}`)
    .setAudience(claims.audience ?? aud)
    .setSubject("user-1")
    .setIssuedAt()
    .setExpirationTime(claims.expiresIn ?? "2h")
    .sign(privateKey);
}

describe("verifyAccessJwt", () => {
  afterEach(() => {
    clearAccessJwksCache();
    vi.unstubAllGlobals();
  });

  it("accepts a token whose signature matches the mocked JWKS", async () => {
    const keys = await keyPair();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        expect(String(input)).toBe(`https://${team}/cdn-cgi/access/certs`);
        return new Response(JSON.stringify({ keys: [keys.jwk] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );
    const identity = await verifyAccessJwt(await sign(keys.privateKey, {}), {
      teamDomain: team,
      aud,
    });
    expect(identity.email).toBe("ryan@rjwilson.dev");
  });

  it("rejects an expired token", async () => {
    const keys = await keyPair();
    const token = await sign(keys.privateKey, { expiresIn: -10 });
    const { createLocalJWKSet } = await import("jose");
    await expect(
      verifyAccessJwt(token, {
        teamDomain: team,
        aud,
        jwks: createLocalJWKSet({ keys: [keys.jwk] }),
      }),
    ).rejects.toMatchObject({
      reason: "expired",
    } satisfies Partial<AccessJwtError>);
  });

  it("rejects the wrong audience and the wrong issuer", async () => {
    const keys = await keyPair();
    const { createLocalJWKSet } = await import("jose");
    const jwks = createLocalJWKSet({ keys: [keys.jwk] });
    await expect(
      verifyAccessJwt(await sign(keys.privateKey, { audience: "other" }), {
        teamDomain: team,
        aud,
        jwks,
      }),
    ).rejects.toMatchObject({ reason: "invalid_claims" });
    await expect(
      verifyAccessJwt(
        await sign(keys.privateKey, { issuer: "https://evil.example" }),
        { teamDomain: team, aud, jwks },
      ),
    ).rejects.toMatchObject({ reason: "invalid_claims" });
  });
});

describe("admin routes", () => {
  const app = createApp();

  it("rejects a missing token", async () => {
    const response = await app.request("/api/v1/admin/session", {}, testEnv());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: {
        code: "unauthorized",
        message: "Admin authentication is required.",
      },
    });
  });

  it("rejects a token when Access is not configured", async () => {
    const response = await app.request(
      "/api/v1/admin/session",
      { headers: { "Cf-Access-Jwt-Assertion": "not-a-jwt" } },
      testEnv({ ACCESS_TEAM_DOMAIN: "", ACCESS_AUD: "" }),
    );
    expect(response.status).toBe(401);
  });

  it("keeps the dev bypass off unless ENVIRONMENT is development", () => {
    expect(
      devAccessBypass(
        testEnv({ ENVIRONMENT: "production", ACCESS_DEV_BYPASS: "true" }),
      ),
    ).toBe(false);
    expect(
      devAccessBypass(
        testEnv({ ENVIRONMENT: "development", ACCESS_DEV_BYPASS: "true" }),
      ),
    ).toBe(true);
  });

  it("allows the dev bypass only in development", async () => {
    const denied = await app.request(
      "/api/v1/admin/session",
      {},
      testEnv({ ENVIRONMENT: "production", ACCESS_DEV_BYPASS: "true" }),
    );
    expect(denied.status).toBe(401);
    const allowed = await app.request(
      "/api/v1/admin/session",
      {},
      testEnv({ ENVIRONMENT: "development", ACCESS_DEV_BYPASS: "true" }),
    );
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toEqual({ ok: true, email: null });
  });
});
