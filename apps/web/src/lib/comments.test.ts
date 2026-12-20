import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  COMMENTS_OFF_MESSAGE,
  PENDING_MODERATION_MESSAGE,
  buildCommentRequest,
  commentErrorMessage,
  commentsConfigFromEnv,
  formatCommentDate,
  parseCommentPage,
  parseCreatedComment,
  sanitizeCommentHtml,
  threadComments,
} from "./comments.ts";

describe("comments config", () => {
  it("stays off when the API base is missing or empty", () => {
    assert.deepEqual(commentsConfigFromEnv({}), {
      enabled: false,
      apiBase: null,
      siteKey: null,
    });
    assert.equal(commentsConfigFromEnv({ apiBase: "   " }).enabled, false);
    assert.equal(COMMENTS_OFF_MESSAGE.length > 0, true);
  });

  it("uses an http origin and trims the site key", () => {
    assert.deepEqual(
      commentsConfigFromEnv({
        apiBase: "https://api.rjwilson.dev/",
        siteKey: " site-key ",
      }),
      {
        enabled: true,
        apiBase: "https://api.rjwilson.dev",
        siteKey: "site-key",
      },
    );
    assert.equal(
      commentsConfigFromEnv({ apiBase: "javascript:alert(1)" }).enabled,
      false,
    );
  });
});

describe("comment form helpers", () => {
  it("builds a payload without a blank email and rejects a filled honeypot", () => {
    const built = buildCommentRequest({
      authorName: " Ada ",
      authorEmail: "  ",
      body: "Hello **there**",
      honeypot: "",
      turnstileToken: "token",
      parentId: "parent-1",
    });
    assert.equal(built.ok, true);
    if (built.ok) {
      assert.deepEqual(built.body, {
        authorName: "Ada",
        body: "Hello **there**",
        turnstileToken: "token",
        parentId: "parent-1",
      });
    }
    assert.equal(
      buildCommentRequest({
        authorName: "Ada",
        authorEmail: "",
        body: "Hello",
        honeypot: "spam",
        turnstileToken: "token",
      }).ok,
      false,
    );
  });

  it("maps moderation, rate limit, and turnstile failures", () => {
    assert.match(PENDING_MODERATION_MESSAGE, /waiting for review/);
    assert.match(commentErrorMessage(429, "rate_limited"), /Too many comments/);
    assert.match(
      commentErrorMessage(403, "turnstile_failed"),
      /Bot verification/,
    );
    assert.match(commentErrorMessage(400, "bad_request"), /Check the comment/);
  });

  it("threads one level and drops private fields from parsed pages", () => {
    const threaded = threadComments([
      comment("a", null),
      comment("b", "a"),
      comment("c", "missing"),
    ]);
    assert.deepEqual(
      threaded.map((item) => [item.id, item.replies.map((reply) => reply.id)]),
      [
        ["a", ["b"]],
        ["c", []],
      ],
    );
    assert.equal(
      parseCommentPage({
        items: [{ ...comment("a", null), authorEmail: "ada@example.com" }],
        nextCursor: null,
      }),
      null,
    );
    const parsed = parseCreatedComment(comment("a", null));
    assert.equal(parsed?.status, "approved");
    assert.equal(
      formatCommentDate("2026-01-02T15:04:00.000Z").includes("2026"),
      true,
    );
  });

  it("strips scripts and unsafe links before display", () => {
    const html = sanitizeCommentHtml(
      '<p>Hi</p><script>alert(1)</script><img src=x onerror="alert(1)"><a href="javascript:alert(1)" onclick="alert(1)">x</a><a href="https://example.com" onclick="alert(1)">ok</a>',
    );
    assert.equal(html.includes("<script"), false);
    assert.equal(html.toLowerCase().includes("onerror"), false);
    assert.equal(html.toLowerCase().includes("javascript:"), false);
    assert.equal(html.includes("https://example.com"), true);
    assert.equal(html.includes("onclick"), false);
    assert.equal(html.includes("<p>Hi</p>"), true);
  });
});

function comment(id: string, parentId: string | null) {
  return {
    id,
    postSlug: "welcome-to-my-blog",
    parentId,
    authorName: "Ada",
    bodyMd: "Hello",
    bodyHtml: "<p>Hello</p>",
    status: "approved",
    createdAt: "2026-01-02T15:04:00.000Z",
    updatedAt: null,
  };
}
