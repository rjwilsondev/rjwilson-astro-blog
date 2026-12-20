import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  LQIP_EDGE,
  placeholderForFile,
  placeholderStyle,
} from "./placeholder.ts";

const swans = fileURLToPath(new URL("../img/swans.jpg", import.meta.url));
const portrait = fileURLToPath(new URL("../img/me.png", import.meta.url));

describe("placeholderForFile", () => {
  it("builds a compact SVG blur and a dominant color", async () => {
    const placeholder = await placeholderForFile(swans);
    const svg = decodeURIComponent(placeholder.lqip);

    assert.match(placeholder.lqip, /^data:image\/svg\+xml,/);
    assert.match(svg, /<feGaussianBlur stdDeviation="1"/);
    assert.match(svg, /data:image\/webp;base64,/);
    assert.match(svg, new RegExp(`viewBox="0 0 ${LQIP_EDGE} `));
    assert.match(placeholder.color, /^#[0-9a-f]{6}$/);
    assert.ok(
      placeholder.lqip.length <= 900,
      `lqip is ${placeholder.lqip.length} bytes`,
    );
  });

  it("keeps the portrait placeholder compact too", async () => {
    const placeholder = await placeholderForFile(portrait);
    const svg = decodeURIComponent(placeholder.lqip);
    assert.match(svg, /feGaussianBlur/);
    assert.match(placeholder.color, /^#[0-9a-f]{6}$/);
    assert.ok(placeholder.lqip.length <= 900);
  });

  it("caches a file for the rest of the build", async () => {
    const first = placeholderForFile(swans);
    const second = placeholderForFile(swans);
    assert.equal(first, second);
    assert.equal((await first).lqip, (await second).lqip);
  });

  it("uses the blur for priority images and only the color otherwise", async () => {
    const placeholder = await placeholderForFile(swans);
    const priority = placeholderStyle(placeholder, true);
    const rest = placeholderStyle(placeholder, false);

    assert.match(priority, /background-image:url\("data:image\/svg\+xml,/);
    assert.match(priority, /feGaussianBlur/);
    assert.equal(rest, `background-color:${placeholder.color}`);
    assert.doesNotMatch(rest, /svg/);
  });
});
