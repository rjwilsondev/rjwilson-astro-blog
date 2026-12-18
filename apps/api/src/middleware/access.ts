import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import type { JWTVerifyGetKey } from "jose";
import type { Context, MiddlewareHandler } from "hono";
import { ApiError } from "../lib/errors.ts";
import type { AppEnv } from "../types.ts";

const ACCESS_HEADER = "cf-access-jwt-assertion";

export type AccessFailure =
  "expired" | "invalid_signature" | "invalid_claims" | "malformed";

export class AccessJwtError extends Error {
  constructor(readonly reason: AccessFailure) {
    super(reason);
    this.name = "AccessJwtError";
  }
}

export interface AccessIdentity {
  email: string | null;
  sub: string | null;
}

export interface VerifyAccessOptions {
  teamDomain: string;
  aud: string;
  jwks?: JWTVerifyGetKey;
}

const jwksCache = new Map<string, JWTVerifyGetKey>();

export function remoteAccessJwks(teamDomain: string): JWTVerifyGetKey {
  const cached = jwksCache.get(teamDomain);
  if (cached) return cached;
  const jwks = createRemoteJWKSet(
    new URL(`https://${teamDomain}/cdn-cgi/access/certs`),
  );
  jwksCache.set(teamDomain, jwks);
  return jwks;
}

export function clearAccessJwksCache(): void {
  jwksCache.clear();
}

export function devAccessBypass(env: Env): boolean {
  return env.ENVIRONMENT === "development" && env.ACCESS_DEV_BYPASS === "true";
}

export async function verifyAccessJwt(
  token: string,
  options: VerifyAccessOptions,
): Promise<AccessIdentity> {
  const teamDomain = options.teamDomain.trim();
  const aud = options.aud.trim();
  if (!teamDomain || !aud) {
    throw new AccessJwtError("malformed");
  }
  try {
    const { payload } = await jwtVerify(
      token,
      options.jwks ?? remoteAccessJwks(teamDomain),
      {
        issuer: `https://${teamDomain}`,
        audience: aud,
      },
    );
    const email = typeof payload.email === "string" ? payload.email : null;
    const sub = typeof payload.sub === "string" ? payload.sub : null;
    return { email, sub };
  } catch (error) {
    if (error instanceof errors.JWTExpired) {
      throw new AccessJwtError("expired");
    }
    if (error instanceof errors.JWTClaimValidationFailed) {
      throw new AccessJwtError("invalid_claims");
    }
    if (error instanceof errors.JWSSignatureVerificationFailed) {
      throw new AccessJwtError("invalid_signature");
    }
    throw new AccessJwtError("malformed");
  }
}

export function requireAccess(): MiddlewareHandler<AppEnv> {
  return async (c: Context<AppEnv>, next) => {
    if (devAccessBypass(c.env)) {
      c.set("accessEmail", null);
      await next();
      return;
    }
    const token = c.req.header(ACCESS_HEADER);
    if (!token) {
      throw new ApiError(
        401,
        "unauthorized",
        "Admin authentication is required.",
      );
    }
    try {
      const identity = await verifyAccessJwt(token, {
        teamDomain: c.env.ACCESS_TEAM_DOMAIN,
        aud: c.env.ACCESS_AUD,
      });
      c.set("accessEmail", identity.email);
    } catch {
      throw new ApiError(401, "unauthorized", "Admin authentication failed.");
    }
    await next();
  };
}
