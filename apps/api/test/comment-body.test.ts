import { describe, expect, it } from "vitest";
import {
  CommentBodyError,
  assertLinkLimit,
  countLinks,
  renderCommentMarkdown,
  sanitizeCommentHtml,
} from "../src/lib/comment-body.ts";

describe("comment markdown", () => {
  it("renders a small subset and escapes raw html", () => {
    const html = renderCommentMarkdown(
      "Hello **bold** and *italic* with `code`.\n\nSee [the post](https://example.com/a).",
    );
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<code>code</code>");
    expect(html).toContain(
      '<a href="https://example.com/a" rel="nofollow noopener noreferrer">the post</a>',
    );
    expect(html.startsWith("<p>")).toBe(true);
  });

  it("does not keep scripts, event handlers, or javascript urls", () => {
    const html = renderCommentMarkdown(
      '<script>alert(1)</script><img src=x onerror="alert(1)"> [click](javascript:alert(1))',
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("click");
    expect(
      sanitizeCommentHtml(
        '<a href="javascript:alert(1)" onclick="alert(1)">x</a><script>alert(1)</script>',
      ),
    ).toBe("x");
  });

  it("counts markdown, bare, and www links and rejects more than two", () => {
    expect(countLinks("See https://a.test and www.b.test")).toBe(2);
    expect(
      countLinks("[one](https://a.test) [two](https://b.test) https://c.test"),
    ).toBe(3);
    expect(() =>
      assertLinkLimit(
        "[one](https://a.test) [two](https://b.test) https://c.test",
      ),
    ).toThrow(CommentBodyError);
  });
});
