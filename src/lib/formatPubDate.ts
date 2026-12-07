const pubDateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

/** YAML dates become UTC midnight. Format that calendar day, not the machine timezone. */
export function formatPubDate(date: Date): string {
  return pubDateFormat.format(date);
}
