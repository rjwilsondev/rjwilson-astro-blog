import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  KNOWN_POST_SLUGS,
  assertKnownPostList,
} from "../src/lib/known-posts.ts";

function markdownSlugs(directory: string): string[] {
  const slugs: string[] = [];
  const visit = (current: string) => {
    for (const entry of readdirSync(current)) {
      const full = path.join(current, entry);
      if (statSync(full).isDirectory()) {
        visit(full);
        continue;
      }
      if (!entry.endsWith(".md")) continue;
      slugs.push(
        path
          .relative(directory, full)
          .replaceAll("\\", "/")
          .replace(/\.md$/, ""),
      );
    }
  };
  visit(directory);
  return slugs;
}

describe("known post slugs", () => {
  it("matches the blog collection ids on disk", () => {
    assertKnownPostList();
    const postsDir = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      "../../web/src/data/posts",
    );
    expect([...KNOWN_POST_SLUGS].sort()).toEqual(
      markdownSlugs(postsDir).sort(),
    );
  });
});
