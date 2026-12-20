const BOT_USER_AGENT =
  /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|quora link|wget|curl\/|headless|lighthouse|bytespider|petalbot|semrush|ahrefs|python-requests|go-http-client|ia_archiver/i;

/** Bots and prefetch requests must not create view rows. */
export function isUncountedViewRequest(request: Request): boolean {
  const userAgent = request.headers.get("user-agent") ?? "";
  if (userAgent.length > 0 && BOT_USER_AGENT.test(userAgent)) {
    return true;
  }
  const purpose = [
    request.headers.get("purpose"),
    request.headers.get("sec-purpose"),
    request.headers.get("x-purpose"),
    request.headers.get("x-moz"),
  ]
    .filter((value): value is string => Boolean(value))
    .join(" ")
    .toLowerCase();
  return purpose.includes("prefetch") || purpose.includes("prerender");
}
