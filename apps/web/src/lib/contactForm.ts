/**
 * Contact form behavior shared by `/contact` and its tests.
 * `DEFAULT_CONTACT_API_BASE_URL` matches `DEFAULT_API_BASE_URL` in `@rjwilson/shared`.
 */

export const DEFAULT_CONTACT_API_BASE_URL = "https://api.rjwilson.dev";

const VISITOR_ID_STORAGE_KEY = "rjwilson.visitor-id";
const VISITOR_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ContactFieldValues {
  name: string;
  email: string;
  subject: string;
  message: string;
  honeypot: string;
}

export interface ContactFieldError {
  path: string;
  message: string;
}

export type ContactSubmitResult =
  | { ok: true; id: string }
  | {
      ok: false;
      status: number;
      message: string;
      fieldErrors: ContactFieldError[];
    };

export interface VisitorIdStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Missing or blank means local dev has not configured the API. `undefined` uses the production default. */
export function resolveContactApiBase(
  value: string | undefined | null,
): string | null {
  if (value == null) return DEFAULT_CONTACT_API_BASE_URL;
  const trimmed = value.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  const path = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${path === "" || path === "/" ? "" : path}`;
}

export function contactSubmitUrl(base: string): string {
  const trimmed = base.replace(/\/+$/, "");
  if (trimmed.endsWith("/api/v1")) return `${trimmed}/contact`;
  return `${trimmed}/api/v1/contact`;
}

export function validateContactFields(
  values: ContactFieldValues,
): ContactFieldError[] {
  const errors: ContactFieldError[] = [];
  const name = values.name.trim();
  const email = values.email.trim();
  const subject = values.subject.trim();
  const message = values.message.trim();

  if (name.length < 1) {
    errors.push({ path: "name", message: "Enter your name." });
  } else if (name.length > 100) {
    errors.push({
      path: "name",
      message: "Name must be 100 characters or fewer.",
    });
  }

  if (email.length < 1) {
    errors.push({ path: "email", message: "Enter your email address." });
  } else if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    errors.push({ path: "email", message: "Enter a valid email address." });
  }

  if (subject.length > 150) {
    errors.push({
      path: "subject",
      message: "Subject must be 150 characters or fewer.",
    });
  }

  if (message.length < 10) {
    errors.push({
      path: "message",
      message: "Message must be at least 10 characters.",
    });
  } else if (message.length > 5000) {
    errors.push({
      path: "message",
      message: "Message must be 5,000 characters or fewer.",
    });
  }

  if (values.honeypot.trim().length > 0) {
    errors.push({ path: "form", message: "The form could not be sent." });
  }

  return errors;
}

export function messageForContactFailure(
  status: number,
  code?: string,
): string {
  if (code === "validation_error") {
    return "Check the highlighted fields and try again.";
  }
  if (code === "turnstile_failed") {
    return "Bot verification failed. Please try again.";
  }
  if (code === "rate_limited") {
    return "Too many messages were sent from this network. Wait a minute and try again.";
  }
  if (code === "service_unavailable") {
    return "The contact form is unavailable right now. Email ryan@rjwilson.dev instead.";
  }
  if (code === "payload_too_large") {
    return "That message is too large to send.";
  }
  if (status === 0) {
    return "Could not reach the server. Check your connection, or email ryan@rjwilson.dev.";
  }
  return "Something went wrong sending your message. Email ryan@rjwilson.dev if it keeps happening.";
}

export function fieldErrorsFromServer(
  details: { path: string; message: string }[] | undefined,
): ContactFieldError[] {
  if (!details) return [];
  return details.map((detail) =>
    detail.path === "honeypot"
      ? { path: "form", message: "The form could not be sent." }
      : { path: detail.path, message: detail.message },
  );
}

function browserStorage(): VisitorIdStorage | null {
  const candidate = (globalThis as { localStorage?: VisitorIdStorage })
    .localStorage;
  if (!candidate || typeof candidate.getItem !== "function") return null;
  return candidate;
}

/** Same localStorage key as the shared visitor helper. Returns null when storage is unavailable. */
export function readContactVisitorId(
  storage?: VisitorIdStorage | null,
): string | null {
  const target = storage === undefined ? browserStorage() : storage;
  if (!target) return null;
  try {
    const existing = target.getItem(VISITOR_ID_STORAGE_KEY);
    if (existing && VISITOR_ID_PATTERN.test(existing)) return existing;
    const created = crypto.randomUUID();
    target.setItem(VISITOR_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return null;
  }
}

export async function submitContactRequest(options: {
  apiBase: string | null;
  values: ContactFieldValues;
  turnstileToken: string;
  fetchImpl?: typeof fetch;
  storage?: VisitorIdStorage | null;
}): Promise<ContactSubmitResult> {
  if (!options.apiBase) {
    return {
      ok: false,
      status: 0,
      message:
        "The contact form is not configured in this environment. Email ryan@rjwilson.dev instead.",
      fieldErrors: [],
    };
  }

  const fieldErrors = validateContactFields(options.values);
  if (fieldErrors.length > 0) {
    return {
      ok: false,
      status: 400,
      message: fieldErrors.some((error) => error.path === "form")
        ? "The form could not be sent."
        : "Check the highlighted fields and try again.",
      fieldErrors,
    };
  }

  if (!options.turnstileToken.trim()) {
    return {
      ok: false,
      status: 400,
      message: "Complete the bot check, then send the form again.",
      fieldErrors: [],
    };
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  const visitorId = readContactVisitorId(options.storage);
  if (visitorId) headers["x-visitor-id"] = visitorId;

  const subject = options.values.subject.trim();
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(contactSubmitUrl(options.apiBase), {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: options.values.name.trim(),
        email: options.values.email.trim(),
        ...(subject ? { subject } : {}),
        message: options.values.message.trim(),
        honeypot: "",
        turnstileToken: options.turnstileToken.trim(),
      }),
    });
  } catch {
    return {
      ok: false,
      status: 0,
      message: messageForContactFailure(0),
      fieldErrors: [],
    };
  }

  if (response.ok) {
    const body = (await response.json().catch(() => null)) as {
      id?: unknown;
    } | null;
    return { ok: true, id: typeof body?.id === "string" ? body.id : "" };
  }

  const body = (await response.json().catch(() => null)) as {
    error?: {
      code?: string;
      details?: { path: string; message: string }[];
    };
  } | null;
  const serverFields = fieldErrorsFromServer(body?.error?.details);
  return {
    ok: false,
    status: response.status,
    message: serverFields.some((error) => error.path === "form")
      ? "The form could not be sent."
      : messageForContactFailure(response.status, body?.error?.code),
    fieldErrors: serverFields,
  };
}
