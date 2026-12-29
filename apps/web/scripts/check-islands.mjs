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
    /solid-js|NetworkWaterfall|LogConsole|component-url=|renderer-url=/.test(
      html,
    ),
    false,
    `${label} should not reference Solid or an interactive chunk`,
  );
}

function linkedChunks(source) {
  return [
    ...new Set(
      [...source.matchAll(/(?:from|import)"\.\/([^"]+\.js)"/g)].map(
        (match) => match[1],
      ),
    ),
  ];
}

function inspectIsland(html, label) {
  assert.match(html, /name="robots" content="noindex, nofollow"/);
  assert.match(html, /expressive-code/);
  const island = html.match(/<astro-island\b[^>]*>/);
  assert.ok(island, `${label} should render an <astro-island>`);
  assert.match(island[0], /client="visible"/);
  assert.equal(island[0].includes('client="load"'), false);
  assert.equal(html.includes('client="load"'), false);

  const componentUrl = island[0].match(/component-url="(\/_astro\/[^"]+\.js)"/);
  const rendererUrl = island[0].match(/renderer-url="(\/_astro\/[^"]+\.js)"/);
  assert.ok(
    componentUrl,
    `${label} should point at an external component chunk`,
  );
  assert.ok(rendererUrl, `${label} should point at an external renderer chunk`);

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
    html.includes(componentSource.slice(0, 180)),
    false,
    `${label} component chunk should not be inlined in the HTML`,
  );
  assert.equal(
    html.includes(rendererSource.slice(0, 180)),
    false,
    `${label} Solid runtime should not be inlined in the HTML`,
  );

  const runtimeNames = linkedChunks(rendererSource);
  assert.ok(
    runtimeNames.length > 0,
    `${label} renderer should import the Solid runtime`,
  );
  const extraNames = [
    ...linkedChunks(componentSource),
    ...runtimeNames.flatMap((name) =>
      linkedChunks(read(join(dist, "_astro", name))),
    ),
  ];
  const runtimeFiles = [...new Set([...runtimeNames, ...extraNames])].map(
    (name) => ({
      href: `/_astro/${name}`,
      file: join(dist, "_astro", name),
    }),
  );
  for (const runtime of runtimeFiles) {
    assert.equal(existsSync(runtime.file), true, runtime.href);
    const source = read(runtime.file);
    assert.equal(html.includes(source.slice(0, 180)), false, runtime.href);
  }

  return {
    componentHref,
    rendererHref,
    componentSource,
    rendererSource,
    runtimeFiles,
  };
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
const demo = read(
  resolveHtml([
    "demos/network-waterfall/index.html",
    "demos/network-waterfall.html",
  ]),
);
const logs = read(
  resolveHtml(["demos/log-console/index.html", "demos/log-console.html"]),
);

assertPlain(home, "/");
assertPlain(blog, "/blog");
assertPlain(post, "/blog/welcome-to-my-blog");

assert.match(post, /Welcome to my Blog/);
assert.match(post, /expressive-code/);
assert.equal(blog.includes("/demos/"), false);
assert.equal(blog.includes("log-console"), false);
assert.equal(home.includes("log-console"), false);

const waterfall = inspectIsland(demo, "/demos/network-waterfall");
const logConsole = inspectIsland(logs, "/demos/log-console");

function islandFallback(html) {
  const islandBody = html.slice(html.indexOf("<astro-island"));
  const islandEnd = islandBody.indexOf("</astro-island>");
  assert.ok(islandEnd > 0);
  return islandBody.slice(0, islandEnd);
}

const waterfallFallback = islandFallback(demo);
assert.match(waterfallFallback, /welcome-to-my-blog/);
assert.match(waterfallFallback, /Fiber/);
assert.match(waterfallFallback, /data-waterfall/);

const logFallback = islandFallback(logs);
assert.match(logFallback, /data-log-console/);
assert.match(logFallback, /Normal traffic/);
assert.match(logFallback, /Retry storm/);
assert.match(logFallback, /DB timeout cascade/);
assert.match(logFallback, /accepted GET \/blog\/welcome-to-my-blog/);
assert.match(logFallback, /DEBUG/);
assert.match(logFallback, /logfmt/);

const islandChunks = [waterfall, logConsole];
for (const html of [home, blog, post]) {
  for (const island of islandChunks) {
    assert.equal(html.includes(island.componentHref), false);
    assert.equal(html.includes(island.rendererHref), false);
    for (const runtime of island.runtimeFiles) {
      assert.equal(html.includes(runtime.href), false, runtime.href);
    }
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
assert.equal(rss.includes("log-console"), false);

function report(island) {
  return {
    client: "visible",
    component: island.componentHref,
    componentGzip: gzipSync(island.componentSource).length,
    renderer: island.rendererHref,
    rendererGzip: gzipSync(island.rendererSource).length,
    solidRuntime: island.runtimeFiles.map((runtime) => ({
      href: runtime.href,
      gzip: gzipSync(readFileSync(runtime.file)).length,
    })),
  };
}

console.log(
  JSON.stringify(
    {
      plainPages: ["/", "/blog", "/blog/welcome-to-my-blog"],
      plainIslandBytes: 0,
      demos: {
        "/demos/network-waterfall": report(waterfall),
        "/demos/log-console": report(logConsole),
      },
    },
    null,
    2,
  ),
);
