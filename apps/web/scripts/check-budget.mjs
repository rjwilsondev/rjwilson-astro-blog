import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";

/** Cloudflare's edge serves about this level. Level 11 under-reports. */
export const BROTLI_QUALITY = 4;
/** Whole document, for every page that is not a blog post. */
export const PAGE_BUDGET = 14_000;
/** Bytes before `<article class="post` on a blog post. */
export const POST_HEAD_BUDGET = 12_000;
/** Warn above this growth against perf-baseline.json. Does not fail the run. */
export const GROWTH_RATIO = 0.1;
export const ARTICLE_MARKER = '<article class="post';

const webRoot = fileURLToPath(new URL("..", import.meta.url));
const distDir = join(webRoot, "dist");
const baselinePath = join(webRoot, "perf-baseline.json");

export function brotliSize(contents) {
  const source = Buffer.isBuffer(contents) ? contents : Buffer.from(contents);
  return brotliCompressSync(source, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY,
    },
  }).length;
}

export function routeFromRelative(htmlRelativePath) {
  let route = htmlRelativePath.replaceAll("\\", "/");
  if (route.endsWith("/index.html")) {
    route = route.slice(0, -"/index.html".length);
  } else if (route.endsWith(".html")) {
    route = route.slice(0, -".html".length);
  }
  if (route === "" || route === "index") return "/";
  return `/${route}`;
}

/** A post is `/blog/<slug>`, not the `/blog` index. */
export function isBlogPost(route) {
  return route.startsWith("/blog/");
}

/** Unlisted proof pages. They are measured, and they do not use the page budget. */
export function isDemo(route) {
  return route === "/demos" || route.startsWith("/demos/");
}

export function measureHtml(route, html) {
  const bytes = brotliSize(html);
  if (isDemo(route)) {
    return { route, kind: "demo", bytes };
  }
  if (!isBlogPost(route)) {
    return { route, kind: "page", bytes };
  }
  const markerAt = html.indexOf(ARTICLE_MARKER);
  if (markerAt < 0) {
    return {
      route,
      kind: "post",
      bytes,
      beforeArticle: null,
    };
  }
  return {
    route,
    kind: "post",
    bytes,
    beforeArticle: brotliSize(html.slice(0, markerAt)),
  };
}

export function baselineDocument(measurements) {
  const pages = {};
  for (const measurement of [...measurements].sort((a, b) =>
    a.route.localeCompare(b.route),
  )) {
    const entry = { bytes: measurement.bytes };
    if (measurement.kind === "post" && measurement.beforeArticle != null) {
      entry.beforeArticle = measurement.beforeArticle;
    }
    pages[measurement.route] = entry;
  }
  return {
    brotliQuality: BROTLI_QUALITY,
    pages,
  };
}

function growthRatio(current, previous) {
  if (previous === 0) return current > 0 ? Infinity : 0;
  return (current - previous) / previous;
}

/**
 * @param {ReturnType<typeof measureHtml>[]} measurements
 * @param {{ brotliQuality?: number, pages?: Record<string, { bytes: number }> }} baseline
 */
export function evaluate(measurements, baseline) {
  const failures = [];
  const warnings = [];

  if (
    !baseline ||
    baseline.brotliQuality !== BROTLI_QUALITY ||
    !baseline.pages
  ) {
    failures.push(
      `perf-baseline.json must record brotliQuality ${BROTLI_QUALITY} and a pages map`,
    );
    return { failures, warnings };
  }

  const seen = new Set();
  for (const measurement of measurements) {
    seen.add(measurement.route);
    if (measurement.kind === "post") {
      if (measurement.beforeArticle == null) {
        failures.push(
          `${measurement.route} is a blog post and has no ${ARTICLE_MARKER} marker`,
        );
      } else if (measurement.beforeArticle > POST_HEAD_BUDGET) {
        failures.push(
          `${measurement.route} is ${measurement.beforeArticle} B before the article, over the ${POST_HEAD_BUDGET} B budget`,
        );
      }
    } else if (measurement.kind !== "demo" && measurement.bytes > PAGE_BUDGET) {
      failures.push(
        `${measurement.route} is ${measurement.bytes} B, over the ${PAGE_BUDGET} B budget`,
      );
    }

    const previous = baseline.pages[measurement.route];
    if (!previous) {
      warnings.push(`${measurement.route} has no entry in perf-baseline.json`);
      continue;
    }
    const ratio = growthRatio(measurement.bytes, previous.bytes);
    if (ratio > GROWTH_RATIO) {
      const percent = (ratio * 100).toFixed(1);
      warnings.push(
        `${measurement.route} grew ${percent}% (${previous.bytes} B -> ${measurement.bytes} B)`,
      );
    }
  }

  for (const route of Object.keys(baseline.pages).sort()) {
    if (!seen.has(route)) {
      warnings.push(`${route} is in perf-baseline.json but was not built`);
    }
  }

  return { failures, warnings };
}

function walkHtml(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...walkHtml(path));
    } else if (entry.name.endsWith(".html")) {
      found.push(path);
    }
  }
  return found;
}

export function measureDist(dir = distDir) {
  return walkHtml(dir)
    .map((file) => {
      const route = routeFromRelative(relative(dir, file));
      return measureHtml(route, readFileSync(file, "utf8"));
    })
    .sort((a, b) => a.route.localeCompare(b.route));
}

function formatBytes(value) {
  return value.toLocaleString("en-US");
}

function printReport(measurements, failures, warnings) {
  const rows = measurements.map((measurement) => {
    const limit =
      measurement.kind === "post"
        ? POST_HEAD_BUDGET
        : measurement.kind === "demo"
          ? "—"
          : PAGE_BUDGET;
    const guarded =
      measurement.kind === "post"
        ? measurement.beforeArticle
        : measurement.bytes;
    const over =
      measurement.kind === "post"
        ? measurement.beforeArticle == null ||
          measurement.beforeArticle > POST_HEAD_BUDGET
        : measurement.kind !== "demo" && measurement.bytes > PAGE_BUDGET;
    return {
      route: measurement.route,
      kind: measurement.kind,
      brotli: formatBytes(measurement.bytes),
      before:
        measurement.beforeArticle == null
          ? "—"
          : formatBytes(measurement.beforeArticle),
      limit: typeof limit === "number" ? formatBytes(limit) : limit,
      status: over || guarded == null ? "fail" : "ok",
    };
  });
  const columns = ["route", "kind", "brotli", "before", "limit", "status"];
  const width = Object.fromEntries(
    columns.map((column) => [
      column,
      Math.max(column.length, ...rows.map((row) => row[column].length)),
    ]),
  );
  const line = (row) =>
    columns.map((column) => row[column].padEnd(width[column])).join("  ");
  console.log(
    line(Object.fromEntries(columns.map((column) => [column, column]))),
  );
  for (const row of rows) console.log(line(row));
  for (const warning of warnings) console.log(`warning: ${warning}`);
  for (const failure of failures) console.error(`fail: ${failure}`);
}

function readBaseline() {
  return JSON.parse(readFileSync(baselinePath, "utf8"));
}

function main() {
  const write = process.argv.includes("--write-baseline");
  const measurements = measureDist();
  if (measurements.length === 0) {
    console.error(`fail: no HTML pages in ${distDir}`);
    process.exitCode = 1;
    return;
  }
  if (write) {
    const document = baselineDocument(measurements);
    writeFileSync(baselinePath, `${JSON.stringify(document, null, 2)}\n`);
    console.log(`wrote ${baselinePath}`);
  }
  let baseline;
  try {
    baseline = readBaseline();
  } catch (error) {
    console.error(
      `fail: could not read ${baselinePath} (${error instanceof Error ? error.message : error})`,
    );
    process.exitCode = 1;
    return;
  }
  const { failures, warnings } = evaluate(measurements, baseline);
  printReport(measurements, failures, warnings);
  if (failures.length > 0) process.exitCode = 1;
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) main();
