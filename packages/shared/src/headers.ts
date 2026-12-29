/** Anonymous visitor id sent by the browser. Never a cookie. */
export const VISITOR_ID_HEADER = "x-visitor-id";

/** localStorage key for the anonymous visitor id. */
export const VISITOR_ID_STORAGE_KEY = "rjwilson.visitor-id";

/** Turnstile token header. JSON bodies may send `turnstileToken` instead. */
export const TURNSTILE_TOKEN_HEADER = "x-turnstile-token";

/** Default API origin for placement A. The site can override this at build time. */
export const DEFAULT_API_BASE_URL = "https://api.rjwilson.dev";

export const SITE_ORIGIN = "https://rjwilson.dev";
