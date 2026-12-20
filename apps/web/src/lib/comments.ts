export const VISITOR_ID_HEADER = "x-visitor-id";
export const VISITOR_ID_STORAGE_KEY = "rjwilson.visitor-id";

export const PENDING_MODERATION_MESSAGE =
  "Thanks. Your comment is waiting for review and will show up after it is approved.";

export const COMMENTS_OFF_MESSAGE = "Comments are unavailable in this build.";

export const COMMENTS_LOAD_ERROR =
  "Comments could not be loaded. You can still try posting, or refresh the page.";

export interface CommentsConfig {
  enabled: boolean;
  apiBase: string | null;
  siteKey: string | null;
}

export interface CommentView {
  id: string;
  postSlug: string;
  parentId: string | null;
  authorName: string;
  bodyMd: string;
  bodyHtml: string;
  status: string;
  createdAt: string;
  updatedAt: string | null;
}

export interface ThreadedComment extends CommentView {
  replies: CommentView[];
}

export interface CommentRequestInput {
  authorName: string;
  authorEmail: string;
  body: string;
  parentId?: string | null;
  honeypot: string;
  turnstileToken: string;
}

export type CommentRequest =
  { ok: true; body: Record<string, string> } | { ok: false; message: string };

const ALLOWED_TAGS = new Set(["p", "br", "strong", "em", "code", "a"]);

export function commentsConfigFromEnv(env: {
  apiBase?: string | undefined;
  siteKey?: string | undefined;
}): CommentsConfig {
  const apiBase = normalizeApiBase(env.apiBase);
  const siteKey = env.siteKey?.trim() || null;
  return {
    enabled: apiBase !== null,
    apiBase,
    siteKey,
  };
}

export function threadComments(
  comments: readonly CommentView[],
): ThreadedComment[] {
  const tops: ThreadedComment[] = [];
  const byId = new Map<string, ThreadedComment>();
  for (const comment of comments) {
    if (comment.parentId) continue;
    const node: ThreadedComment = { ...comment, replies: [] };
    tops.push(node);
    byId.set(comment.id, node);
  }
  for (const comment of comments) {
    if (!comment.parentId) continue;
    const parent = byId.get(comment.parentId);
    if (parent) {
      parent.replies.push(comment);
    } else {
      tops.push({ ...comment, replies: [] });
    }
  }
  return tops;
}

export function buildCommentRequest(
  input: CommentRequestInput,
): CommentRequest {
  if (input.honeypot.trim() !== "") {
    return { ok: false, message: "Comment could not be posted." };
  }
  const authorName = input.authorName.replace(/[\r\n\t]+/g, " ").trim();
  if (!authorName || authorName.length > 80) {
    return { ok: false, message: "Enter a name up to 80 characters." };
  }
  const body = input.body.trim();
  if (!body || body.length > 5000) {
    return { ok: false, message: "Enter a comment up to 5000 characters." };
  }
  const authorEmail = input.authorEmail.trim();
  if (authorEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authorEmail)) {
    return {
      ok: false,
      message: "Enter a valid email address, or leave it blank.",
    };
  }
  const turnstileToken = input.turnstileToken.trim();
  if (!turnstileToken) {
    return { ok: false, message: "Finish the bot check, then submit." };
  }
  const payload: Record<string, string> = {
    authorName,
    body,
    turnstileToken,
  };
  if (authorEmail) payload.authorEmail = authorEmail;
  if (input.parentId) payload.parentId = input.parentId;
  return { ok: true, body: payload };
}

export function commentErrorMessage(
  status: number,
  code: string | null,
): string {
  if (code === "rate_limited" || status === 429) {
    return "Too many comments from this network. Try again in a minute.";
  }
  if (code === "turnstile_failed" || status === 403) {
    return "Bot verification failed. Refresh the page and try again.";
  }
  if (code === "validation_error" || status === 400) {
    return "Check the comment and try again.";
  }
  return "The comment could not be posted. Try again in a moment.";
}

export function formatCommentDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.valueOf())) return "";
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date);
}

export function parseCommentPage(
  value: unknown,
): { items: CommentView[]; nextCursor: string | null } | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { items?: unknown; nextCursor?: unknown };
  if (!Array.isArray(record.items)) return null;
  const items: CommentView[] = [];
  for (const item of record.items) {
    const comment = parseComment(item);
    if (!comment) return null;
    items.push(comment);
  }
  return {
    items,
    nextCursor:
      typeof record.nextCursor === "string" ? record.nextCursor : null,
  };
}

export function parseCreatedComment(value: unknown): CommentView | null {
  return parseComment(value);
}

export function sanitizeCommentHtml(input: string): string {
  let html = input.replace(/\0/g, "");
  html = html.replace(/<!--[\s\S]*?-->/g, "");
  html = html.replace(
    /<\s*(script|style|iframe|object|embed)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi,
    "",
  );
  html = html.replace(/<\s*(script|style|iframe|object|embed)\b[^>]*>/gi, "");
  const open: string[] = [];
  return html.replace(
    /<\/?\s*([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g,
    (full, tagName: string, attrs: string) => {
      const name = tagName.toLowerCase();
      if (!ALLOWED_TAGS.has(name)) return "";
      if (full.startsWith("</")) {
        if (name === "br") return "";
        const index = open.lastIndexOf(name);
        if (index === -1) return "";
        open.splice(index, 1);
        return `</${name}>`;
      }
      if (name === "br") return "<br>";
      if (name === "a") {
        const href = readHref(attrs);
        const url = href ? safeHttpUrl(decodeHtml(href)) : null;
        if (!url) return "";
        open.push(name);
        return `<a href="${escapeHtml(url)}" rel="nofollow noopener noreferrer">`;
      }
      open.push(name);
      return `<${name}>`;
    },
  );
}

export function readErrorCode(value: unknown): string | null {
  if (!value || typeof value !== "object" || !("error" in value)) return null;
  const error = (value as { error?: unknown }).error;
  if (!error || typeof error !== "object" || !("code" in error)) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

function parseComment(value: unknown): CommentView | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.id !== "string" ||
    typeof record.postSlug !== "string" ||
    typeof record.authorName !== "string" ||
    typeof record.bodyMd !== "string" ||
    typeof record.bodyHtml !== "string" ||
    typeof record.status !== "string" ||
    typeof record.createdAt !== "string"
  ) {
    return null;
  }
  if ("authorEmail" in record || "authorHash" in record || "flags" in record) {
    return null;
  }
  return {
    id: record.id,
    postSlug: record.postSlug,
    parentId: typeof record.parentId === "string" ? record.parentId : null,
    authorName: record.authorName,
    bodyMd: record.bodyMd,
    bodyHtml: record.bodyHtml,
    status: record.status,
    createdAt: record.createdAt,
    updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : null,
  };
}

function normalizeApiBase(value: string | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return url.origin + url.pathname.replace(/\/$/, "");
  } catch {
    return null;
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeHttpUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

function readHref(attrs: string): string | null {
  const match =
    /href\s*=\s*"([^"]*)"/i.exec(attrs) ?? /href\s*=\s*'([^']*)'/i.exec(attrs);
  return match?.[1] ?? null;
}

function decodeHtml(value: string): string {
  return value
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}
