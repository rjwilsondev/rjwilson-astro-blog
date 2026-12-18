import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");

function walk(dir) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) files.push(...walk(path));
    else files.push(path);
  }
  return files;
}

function resolveHtml(candidates) {
  for (const candidate of candidates) {
    const path = join(dist, candidate);
    if (existsSync(path)) return path;
  }
  assert.fail(
    `Missing HTML. Looked for ${candidates.join(", ")} under ${dist}`,
  );
}

function read(path) {
  return readFileSync(path, "utf8");
}

function assertPlain(html, label) {
  assert.equal(
    html.includes("<astro-island"),
    false,
    `${label} should not contain an astro-island`,
  );
  assert.equal(
    /solid-js|NetworkWaterfall|component-url=|renderer-url=/.test(html),
    false,
    `${label} should not reference Solid or an interactive chunk`,
  );
}

if (!existsSync(dist)) {
  console.error("dist/ is missing. Run astro build before check:islands.");
  process.exit(1);
}

const home = read(resolveHtml(["index.html"]));
const blog = read(resolveHtml(["blog/index.html"]));
const post = read(
  resolveHtml([
    "blog/welcome-to-my-blog/index.html",
    "blog/welcome-to-my-blog.html",
  ]),
);
const demoPath = resolveHtml([
  "demos/network-waterfall/index.html",
  "demos/network-waterfall.html",
]);
const demo = read(demoPath);

assertPlain(home, "/");
assertPlain(blog, "/blog");
assertPlain(post, "/blog/welcome-to-my-blog");

assert.match(post, /Welcome to my Blog/);
assert.match(post, /expressive-code/);
assert.match(demo, /expressive-code/);
assert.match(demo, /name="robots" content="noindex, nofollow"/);

const island = demo.match(/<astro-island\b[^>]*>/);
assert.ok(island, "demo page should render an <astro-island>");
assert.match(island[0], /client="visible"/);
assert.equal(island[0].includes('client="load"'), false);
assert.equal(demo.includes('client="load"'), false);

const componentUrl = island[0].match(/component-url="(\/_astro\/[^"]+\.js)"/);
const rendererUrl = island[0].match(/renderer-url="(\/_astro\/[^"]+\.js)"/);
assert.ok(componentUrl, "island should point at an external component chunk");
assert.ok(rendererUrl, "island should point at an external renderer chunk");

const componentHref = componentUrl[1];
const rendererHref = rendererUrl[1];
assert.notEqual(componentHref, rendererHref);

const componentFile = join(dist, componentHref.slice(1));
const rendererFile = join(dist, rendererHref.slice(1));
assert.equal(existsSync(componentFile), true, componentHref);
assert.equal(existsSync(rendererFile), true, rendererHref);

const componentSource = read(componentFile);
const rendererSource = read(rendererFile);
assert.ok(componentSource.length > 200);
assert.ok(rendererSource.length > 200);
assert.equal(
  demo.includes(componentSource.slice(0, 180)),
  false,
  "component chunk should not be inlined in the HTML",
);
assert.equal(
  demo.includes(rendererSource.slice(0, 180)),
  false,
  "Solid runtime should not be inlined in the HTML",
);

const runtimeNames = [
  ...new Set(
    [...rendererSource.matchAll(/from"\.\/([^"]+\.js)"/g)].map(
      (match) => match[1],
    ),
  ),
];
assert.ok(runtimeNames.length > 0, "renderer should import the Solid runtime");
const runtimeFiles = runtimeNames.map((name) => ({
  href: `/_astro/${name}`,
  file: join(dist, "_astro", name),
}));
for (const runtime of runtimeFiles) {
  assert.equal(existsSync(runtime.file), true, runtime.href);
  const source = read(runtime.file);
  assert.equal(demo.includes(source.slice(0, 180)), false, runtime.href);
}

const islandBody = demo.slice(demo.indexOf("<astro-island"));
const islandEnd = islandBody.indexOf("</astro-island>");
assert.ok(islandEnd > 0);
const fallback = islandBody.slice(0, islandEnd);
assert.match(fallback, /welcome-to-my-blog/);
assert.match(fallback, /Fiber/);
assert.match(fallback, /data-waterfall/);

for (const html of [home, blog, post]) {
  assert.equal(html.includes(componentHref), false);
  assert.equal(html.includes(rendererHref), false);
  for (const runtime of runtimeFiles) {
    assert.equal(html.includes(runtime.href), false, runtime.href);
  }
}

const sitemap = walk(dist)
  .filter((path) => path.endsWith(".xml") && path.includes("sitemap"))
  .map((path) => read(path))
  .join("\n");
assert.match(sitemap, /welcome-to-my-blog/);
assert.equal(sitemap.includes("/demos/"), false);
assert.equal(sitemap.includes("/404"), false);

const rss = read(join(dist, "rss.xml"));
assert.match(rss, /welcome-to-my-blog/);
assert.equal(rss.includes("network-waterfall"), false);

const componentGzip = gzipSync(componentSource).length;
const rendererGzip = gzipSync(rendererSource).length;
const solidRuntime = runtimeFiles.map((runtime) => ({
  href: runtime.href,
  gzip: gzipSync(readFileSync(runtime.file)).length,
}));

console.log(
  JSON.stringify(
    {
      plainPages: ["/", "/blog", "/blog/welcome-to-my-blog"],
      plainIslandBytes: 0,
      demo: "/demos/network-waterfall",
      client: "visible",
      component: componentHref,
      componentGzip,
      renderer: rendererHref,
      rendererGzip,
      solidRuntime,
    },
    null,
    2,
  ),
);
