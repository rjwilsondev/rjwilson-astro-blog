import assert from "node:assert/strict";
import { describe, it } from "node:test";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createSatteriMarkdownProcessor } from "@astrojs/markdown-satteri";
import { COLUMN_SIZES } from "./imageSlots.ts";
import { bodyImageProperties, postBodyImagePlugin } from "./postBodyImages.ts";
import { placeholderForFile } from "./placeholder.ts";

const postFile = fileURLToPath(
  new URL("../data/posts/welcome-to-my-blog.md", import.meta.url),
);
const portrait = fileURLToPath(new URL("../img/me.png", import.meta.url));

describe("bodyImageProperties", () => {
  it("passes numeric widths to markdown and a space-separated list to MDX", async () => {
    const placeholder = await placeholderForFile(portrait);
    const markdown = bodyImageProperties(placeholder, "markdown");
    const mdx = bodyImageProperties(placeholder, "mdx");

    assert.deepEqual(markdown.widths, [400, 800, 1200]);
    assert.equal(mdx.widths, "400 800 1200");
    assert.equal(markdown.sizes, COLUMN_SIZES);
    assert.equal(markdown.style, `background-color:${placeholder.color}`);
    assert.doesNotMatch(markdown.style, /svg/);
    const reserved = bodyImageProperties(placeholder, "markdown", false, {
      width: 399,
      height: 378,
    });
    assert.equal(
      reserved.style,
      `background-color:${placeholder.color};aspect-ratio:399 / 378`,
    );
    assert.doesNotMatch(reserved.style, /width:\s*auto/);
  });
});

describe("postBodyImagePlugin", () => {
  it("tags a local markdown image and leaves fenced code alone", async () => {
    const processor = await createSatteriMarkdownProcessor({
      hastPlugins: [postBodyImagePlugin()],
      syntaxHighlight: false,
    });
    const source = [
      "![Portrait of Ryan Wilson](../../img/me.png)",
      "",
      "```html",
      '<img src="../../img/me.png" alt="not a photo">',
      "```",
      "",
    ].join("\n");
    const rendered = await processor.render(source, {
      fileURL: pathToFileURL(postFile),
      frontmatter: {},
    });

    const markers = [
      ...rendered.code.matchAll(/__ASTRO_IMAGE_="([^"]+)"/g),
    ].map((match) =>
      JSON.parse(
        match[1].replace(/&(?:#x22|quot);/g, '"').replace(/&amp;/g, "&"),
      ),
    );

    assert.equal(markers.length, 1);
    const image = markers[0];
    assert.deepEqual(image.widths, [400, 800, 1200]);
    assert.equal(image.sizes, COLUMN_SIZES);
    assert.match(
      image.style,
      /^background-color:#[0-9a-f]{6};aspect-ratio:399 \/ 378$/,
    );
    assert.equal(path.resolve(path.dirname(postFile), image.src), portrait);
    assert.match(rendered.code, /not a photo/);
  });
});
