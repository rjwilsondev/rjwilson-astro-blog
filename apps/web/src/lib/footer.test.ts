import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transform } from "@astrojs/compiler-rs";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { footerLinks, footerYear } from "./footer.ts";

const require = createRequire(new URL("../../package.json", import.meta.url));
const astroServer = pathToFileURL(
  require.resolve("astro/runtime/server/index.js"),
).href;
const componentsDir = filePath(new URL("../components/", import.meta.url));

describe("footerYear", () => {
  it("uses the given date instead of a fixed year", () => {
    assert.equal(footerYear(new Date(2024, 6, 1)), 2024);
    assert.equal(footerYear(new Date(2026, 11, 18)), 2026);
  });
});

describe("footerLinks", () => {
  it("points at the existing GitHub, LinkedIn, X, and contact destinations", () => {
    assert.deepEqual(
      footerLinks.map((link) => [link.label, link.href, link.external]),
      [
        ["GitHub", "https://github.com/rjwilsondev", true],
        ["LinkedIn", "https://www.linkedin.com/in/rjwilsondev/", true],
        ["X", "https://twitter.com/rjwilsondev", true],
        ["Contact", "/contact", false],
      ],
    );
    assert.equal(
      footerLinks.some((link) => link.label === "Twitter"),
      false,
    );
  });
});

describe("Footer", () => {
  it("renders a document footer with valid links, the current year, and link attributes", async () => {
    const html = await renderFooter(new Date(2024, 6, 1));
    const links = anchors(html);

    assert.match(html, /^<footer\b/);
    assert.match(html, /<\/footer>$/);
    assert.equal(count(html, "<footer"), count(html, "</footer>"));
    assert.equal(count(html, "<a"), count(html, "</a>"));
    assert.equal(count(html, "<p"), count(html, "</p>"));
    assert.doesNotMatch(html, /Back to top<\/p>/);
    assert.doesNotMatch(html, />Twitter</);

    assert.equal(
      links.find((link) => link.href === "https://github.com/rjwilsondev")
        ?.text,
      "GitHub (opens in a new tab)",
    );
    assert.equal(
      links.find(
        (link) => link.href === "https://www.linkedin.com/in/rjwilsondev/",
      )?.text,
      "LinkedIn (opens in a new tab)",
    );
    assert.equal(
      links.find((link) => link.href === "https://twitter.com/rjwilsondev")
        ?.text,
      "X (opens in a new tab)",
    );
    assert.equal(
      links.find((link) => link.href === "/contact")?.text,
      "Contact",
    );
    assert.equal(
      links.find((link) => link.href === "#main")?.text,
      "Back to top",
    );

    for (const href of [
      "https://github.com/rjwilsondev",
      "https://www.linkedin.com/in/rjwilsondev/",
      "https://twitter.com/rjwilsondev",
    ]) {
      const link = links.find((item) => item.href === href);
      assert.ok(link, href);
      assert.equal(link.target, "_blank");
      assert.equal(link.rel, "noopener noreferrer");
    }

    const contact = links.find((link) => link.href === "/contact");
    assert.ok(contact);
    assert.equal(contact.target, undefined);
    assert.equal(contact.rel, undefined);

    const backToTop = links.find((link) => link.href === "#main");
    assert.ok(backToTop);
    assert.match(backToTop.raw, /^<a\b/);
    assert.match(backToTop.raw, /<\/a>$/);

    assert.match(html, /<nav\b[^>]*aria-label="Social"/);
    assert.match(html, /All rights reserved © RJ Wilson 2024/);
    assert.doesNotMatch(html, /2023/);
  });
});

describe("BaseLayout", () => {
  it("includes the footer component", async () => {
    const source = await readFile(
      filePath(new URL("../layouts/BaseLayout.astro", import.meta.url)),
      "utf8",
    );

    assert.match(
      source,
      /import Footer from "\.\.\/components\/Footer\.astro";/,
    );
    assert.doesNotMatch(source, /\/\/\s*import Footer/);
    assert.match(source, /<Footer\s*\/>/);
    assert.doesNotMatch(source, /<!--\s*<Footer/);
  });
});

async function renderFooter(now: Date): Promise<string> {
  const previous = globalThis.Date;
  globalThis.Date = class extends previous {
    constructor(...args: ConstructorParameters<typeof previous>) {
      super(...(args.length === 0 ? [now] : args));
    }

    static now(): number {
      return now.getTime();
    }
  } as DateConstructor;

  try {
    const dir = await mkdtemp(resolve(tmpdir(), "footer-render-"));
    const compiled = new Map<string, string>();
    const footerFile = resolve(componentsDir, "Footer.astro");
    await compileAstro(footerFile, dir, compiled);
    const module = await import(pathToFileURL(compiled.get(footerFile)!).href);
    const container = await AstroContainer.create();
    return (await container.renderToString(module.default)).trim();
  } finally {
    globalThis.Date = previous;
  }
}

async function compileAstro(
  file: string,
  dir: string,
  compiled: Map<string, string>,
): Promise<void> {
  if (compiled.has(file)) return;

  const source = await readFile(file, "utf8");
  for (const match of source.matchAll(/from\s+["'](\.[^"']+\.astro)["']/g)) {
    await compileAstro(resolve(dirname(file), match[1]!), dir, compiled);
  }

  const result = transform(source, {
    filename: file,
    resolvePath: (specifier) => specifier,
  });
  const errors = (result.diagnostics ?? []).filter(
    (diagnostic) => diagnostic.severity === "error",
  );
  if (errors.length > 0) {
    throw new Error(
      errors
        .map((diagnostic) => diagnostic.text ?? diagnostic.message)
        .join("\n"),
    );
  }

  const code = result.code.replace(
    /from\s+(["'])([^"']+)\1/g,
    (full, _quote: string, specifier: string) => {
      if (specifier === "astro/runtime/server/index.js") {
        return `from ${JSON.stringify(astroServer)}`;
      }
      if (!specifier.startsWith(".")) return full;

      const absolute = resolve(dirname(file), specifier);
      if (specifier.endsWith(".astro")) {
        const output = compiled.get(absolute);
        if (!output) throw new Error(`Missing compiled module for ${absolute}`);
        return `from ${JSON.stringify(pathToFileURL(output).href)}`;
      }

      const tsFile = absolute.endsWith(".ts") ? absolute : `${absolute}.ts`;
      return `from ${JSON.stringify(pathToFileURL(tsFile).href)}`;
    },
  );

  const output = resolve(dir, `${compiled.size}.mjs`);
  await writeFile(output, code);
  compiled.set(file, output);
}

interface Anchor {
  href: string;
  target?: string;
  rel?: string;
  text: string;
  raw: string;
}

function anchors(html: string): Anchor[] {
  return [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((match) => {
    const attrs = match[1] ?? "";
    return {
      href: attr(attrs, "href") ?? "",
      target: attr(attrs, "target"),
      rel: attr(attrs, "rel"),
      text: (match[2] ?? "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
      raw: match[0],
    };
  });
}

function attr(attrs: string, name: string): string | undefined {
  return new RegExp(`${name}="([^"]*)"`).exec(attrs)?.[1];
}

function count(html: string, token: string): number {
  let found = 0;
  let index = 0;
  while (index < html.length) {
    const next = html.indexOf(token, index);
    if (next === -1) break;
    const boundary = html[next + token.length];
    if (
      token.startsWith("</") ||
      boundary === undefined ||
      /[\s>/]/.test(boundary)
    ) {
      found += 1;
    }
    index = next + token.length;
  }
  return found;
}

function filePath(url: URL): string {
  return fileURLToPath(url);
}
