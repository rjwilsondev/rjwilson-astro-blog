const headingPattern = /<h([23])(\s[^>]*)>([\s\S]*?)<\/h\1>/gi;

/** Add a permalink to each h2 and h3 that already has an id. */
export function addHeadingAnchors(html: string): string {
  return html.replace(
    headingPattern,
    (match, level: string, attrs: string, inner: string) => {
      if (inner.includes("heading-anchor")) return match;

      const id = readId(attrs);
      if (!id) return match;

      const text = headingText(inner);
      const label = text ? `Link to section: ${text}` : "Link to this section";
      const anchor =
        `<a class="heading-anchor" href="#${escapeAttr(id)}">` +
        `<span class="heading-anchor-label">${escapeText(label)}</span>` +
        `<span aria-hidden="true">#</span>` +
        `</a>`;

      return `<h${level}${attrs}>${inner}${anchor}</h${level}>`;
    },
  );
}

function readId(attrs: string): string | undefined {
  const match = /\sid=(["'])([^"']+)\1/i.exec(attrs);
  return match?.[2];
}

function headingText(inner: string): string {
  return decodeEntities(inner.replace(/<[^>]*>/g, ""))
    .replace(/\s+/g, " ")
    .trim();
}

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function escapeAttr(value: string): string {
  return escapeText(value).replace(/"/g, "&quot;");
}

function escapeText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
