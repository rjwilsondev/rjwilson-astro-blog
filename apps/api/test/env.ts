export function testEnv(overrides: Partial<Env> = {}): Env {
  const env = {
    ALLOWED_ORIGINS: "https://rjwilson.dev,http://localhost:4321",
    ACCESS_TEAM_DOMAIN: "team.cloudflareaccess.com",
    ACCESS_AUD: "aud-tag",
    ACCESS_DEV_BYPASS: "false",
    ENVIRONMENT: "production",
    VIEWS_ENABLED: "true",
    TURNSTILE_SECRET_KEY: "turnstile-test-secret",
    VISITOR_HASH_SECRET: "visitor-test-secret",
    RESEND_API_KEY: "re_test",
    ...overrides,
  };
  return env as Env;
}
