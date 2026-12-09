const pubDateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  year: "numeric",
  month: "long",
  day: "numeric",
});

/** YAML dates become UTC midnight. Format that calendar day, not the machine timezone. */
export function formatPubDate(date: Date): string {
  return pubDateFormat.format(date);
}

/** `YYYY-MM-DD` for `<time datetime>`, from the same UTC calendar day. */
export function pubDateTime(date: Date): string {
  return date.toISOString().slice(0, 10);
}
