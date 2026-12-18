const MAX_LINKS = 2;

const ALLOWED_TAGS = new Set(["p", "br", "strong", "em", "code", "a"]);

export class CommentBodyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommentBodyError";
  }
}

export function countLinks(source: string): number {
  const markdown = source.match(/\[[^\]]*\]\(\s*https?:\/\/[^)\s]+/gi) ?? [];
  const bare = source.match(/(?<!\()https?:\/\/[^\s)]+/gi) ?? [];
  const www = source.match(/(?:^|[\s(])www\.[^\s)]+/gi) ?? [];
  return markdown.length + bare.length + www.length;
}

export function assertLinkLimit(source: string): void {
  if (countLinks(source) > MAX_LINKS) {
    throw new CommentBodyError("Comments can include at most 2 links.");
  }
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function safeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  return url.href;
}

/** Allowlisted tags only. Every other tag, attribute, and script block is dropped. */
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

/**
 * Small markdown subset: paragraphs, line breaks, bold, italic, inline code, and links.
 * Raw HTML is escaped before any tag is emitted.
 */
export function renderCommentMarkdown(source: string): string {
  const text = source.replaceAll("\r\n", "\n").replaceAll("\r", "\n").trim();
  if (!text) return "";
  const paragraphs = text.split(/\n{2,}/);
  const html = paragraphs
    .map(
      (paragraph) =>
        `<p>${renderInline(paragraph).replaceAll("\n", "<br>")}</p>`,
    )
    .join("");
  return sanitizeCommentHtml(html);
}

function renderInline(input: string): string {
  let index = 0;
  let html = "";
  while (index < input.length) {
    if (input.startsWith("`", index)) {
      const end = input.indexOf("`", index + 1);
      if (end > index + 1) {
        html += `<code>${escapeHtml(input.slice(index + 1, end))}</code>`;
        index = end + 1;
        continue;
      }
    }

    const marker = input.startsWith("**", index)
      ? "**"
      : input.startsWith("__", index)
        ? "__"
        : null;
    if (marker) {
      const end = input.indexOf(marker, index + 2);
      if (end > index + 2) {
        html += `<strong>${renderInline(input.slice(index + 2, end))}</strong>`;
        index = end + marker.length;
        continue;
      }
    }

    const italic = input[index];
    if ((italic === "*" || italic === "_") && input[index + 1] !== italic) {
      const end = input.indexOf(italic, index + 1);
      if (end > index + 1 && input[end + 1] !== italic) {
        html += `<em>${renderInline(input.slice(index + 1, end))}</em>`;
        index = end + 1;
        continue;
      }
    }

    if (input[index] === "[") {
      const labelEnd = input.indexOf("]", index + 1);
      if (labelEnd > index && input[labelEnd + 1] === "(") {
        const hrefEnd = input.indexOf(")", labelEnd + 2);
        if (hrefEnd > labelEnd + 2) {
          const label = input.slice(index + 1, labelEnd);
          const href = input.slice(labelEnd + 2, hrefEnd).trim();
          const url = safeHttpUrl(href);
          const labelHtml = renderInline(label);
          if (url) {
            html += `<a href="${escapeHtml(url)}" rel="nofollow noopener noreferrer">${labelHtml}</a>`;
          } else {
            html += labelHtml;
          }
          index = hrefEnd + 1;
          continue;
        }
      }
    }

    const rest = input.slice(index);
    const next = rest.search(/[`*_[]/);
    if (next <= 0) {
      html += escapeHtml(input[index] ?? "");
      index += 1;
    } else {
      html += escapeHtml(rest.slice(0, next));
      index += next;
    }
  }
  return html;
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
