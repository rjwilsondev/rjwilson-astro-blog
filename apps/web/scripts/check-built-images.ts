import { readdir, readFile, writeFile } from "node:fs/promises";
import { statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkPage,
  classifyPage,
  coverByteProblems,
  parsePictures,
} from "../src/lib/inspectImages.ts";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));

const files = await htmlFiles(dist);
if (files.length === 0) {
  console.error(`No HTML files in ${dist}`);
  process.exit(1);
}

/** The license banner is repeated on every page and counts against the post budget. */
const TAILWIND_BANNER =
  /\/\*! tailwindcss v[\d.]+ \| MIT License \| https:\/\/tailwindcss\.com \*\//g;

let failed = false;
for (const file of files) {
  const html = (await readFile(file, "utf8")).replace(TAILWIND_BANNER, "");
  await writeFile(file, html);
  const relative = path.relative(dist, file);
  const kind = classifyPage(relative);
  const problems = checkPage(html, kind);
  if (kind === "post") {
    problems.push(...coverByteProblems(parsePictures(html), fileSize));
  }
  if (problems.length > 0) {
    failed = true;
    console.error(`\n${relative} (${kind})`);
    for (const problem of problems) console.error(`  - ${problem}`);
  }
}

if (failed) process.exit(1);
console.log(`Checked images in ${files.length} HTML files.`);

function fileSize(url: string): number | undefined {
  const relative = url.startsWith("/") ? url.slice(1) : url;
  try {
    return statSync(path.join(dist, relative)).size;
  } catch {
    return undefined;
  }
}

async function htmlFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const found: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await htmlFiles(full)));
    else if (entry.name.endsWith(".html")) found.push(full);
  }
  return found;
}
