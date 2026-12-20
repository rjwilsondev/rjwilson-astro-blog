import { VISITOR_ID_STORAGE_KEY } from "./headers.ts";

const VISITOR_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const HASH_LENGTH = 32;

export interface VisitorIdStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface VisitorKeyInput {
  secret: string;
  visitorId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  /** UTC calendar day, `YYYY-MM-DD`. Required so the IP fallback cannot last past midnight. */
  utcDate: string;
}

export interface VisitorKey {
  key: string;
  source: "visitor" | "fallback";
}

export function createVisitorId(): string {
  return crypto.randomUUID();
}

export function isVisitorId(value: string): boolean {
  return VISITOR_ID_PATTERN.test(value);
}

function browserStorage(): VisitorIdStorage | null {
  const candidate = (globalThis as { localStorage?: VisitorIdStorage })
    .localStorage;
  if (!candidate || typeof candidate.getItem !== "function") {
    return null;
  }
  return candidate;
}

/**
 * Read the anonymous id from localStorage, or create one and store it.
 * Pass `null` when there is no storage. A storage exception returns a
 * fresh id that is not persisted.
 */
export function readOrCreateVisitorId(
  storage?: VisitorIdStorage | null,
): string {
  const target = storage === undefined ? browserStorage() : storage;
  if (!target) {
    return createVisitorId();
  }
  try {
    const existing = target.getItem(VISITOR_ID_STORAGE_KEY);
    if (existing && isVisitorId(existing)) {
      return existing;
    }
    const created = createVisitorId();
    target.setItem(VISITOR_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return createVisitorId();
  }
}

export function utcDateString(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * HMAC-SHA-256 of the visitor id, truncated to 32 hex characters.
 * With no usable id, the hash covers IP, User-Agent, and the UTC date
 * so it cannot identify anyone across days. The raw id and IP are not returned.
 */
export async function hashVisitorKey(
  input: VisitorKeyInput,
): Promise<VisitorKey> {
  if (!input.secret) {
    throw new Error("VISITOR_HASH_SECRET is required.");
  }
  const visitorId = input.visitorId?.trim() ?? "";
  const source = isVisitorId(visitorId) ? "visitor" : "fallback";
  const material =
    source === "visitor"
      ? `v1|visitor|${visitorId}`
      : `v1|fallback|${input.utcDate}|${input.ip ?? ""}|${input.userAgent ?? ""}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(input.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(material),
  );
  const hex = [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return { key: hex.slice(0, HASH_LENGTH), source };
}
