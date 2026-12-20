import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { columnSizes, imageSlots, sourceHasToc } from "./imageSlots.ts";
import {
  placeholderForFile,
  placeholderStyle,
  type ImagePlaceholder,
} from "./placeholder.ts";

type SourceFormat = "markdown" | "mdx";

interface AstroImageData {
  localImagePaths?: Set<string>;
}

interface ImageNode {
  properties?: Record<string, unknown>;
}

interface ImageVisitorContext {
  fileURL?: URL;
  source: string;
  sourceFormat: string;
  data: { astro?: AstroImageData };
  parent(node: unknown): { type?: string; tagName?: string } | undefined;
  setProperty(node: unknown, key: string, value: unknown): void;
}

/**
 * Attributes for a below-the-fold post image.
 *
 * Markdown's image marker JSON-encodes `widths` as an array, which `getImage`
 * expects. MDX's image component stringifies the property and splits on
 * spaces, so that pipeline gets `"400 800 1200"`.
 */
export function bodyImageProperties(
  placeholder: ImagePlaceholder,
  sourceFormat: SourceFormat,
  hasToc = false,
  size?: { width: number; height: number },
): { widths: number[] | string; sizes: string; style: string } {
  const widths = [...imageSlots.body.widths];
  const ratio =
    size && size.width > 0 && size.height > 0
      ? `;aspect-ratio:${size.width} / ${size.height}`
      : "";
  return {
    widths: sourceFormat === "mdx" ? widths.join(" ") : widths,
    sizes: columnSizes(hasToc),
    // Width stays with the width attribute. Setting width:auto here would
    // collapse the image to 0×0 until the file loads, the same way the cover did.
    style: `${placeholderStyle(placeholder, false)}${ratio}`,
  };
}

/** Sätteri hast plugin. Runs before Astro tags markdown images for `getImage`. */
export function postBodyImagePlugin() {
  return {
    name: "post-body-images",
    element: {
      filter: ["img"],
      async visit(node: ImageNode, ctx: ImageVisitorContext) {
        await applyBodyImage(node, ctx);
      },
    },
  };
}

async function applyBodyImage(
  node: ImageNode,
  ctx: ImageVisitorContext,
): Promise<void> {
  const src = node.properties?.src;
  if (typeof src !== "string" || !ctx.fileURL) return;
  if (insideCode(node, ctx)) return;

  const decoded = decodeURI(src);
  const local = ctx.data.astro?.localImagePaths;
  if (!local?.has(src) && !local?.has(decoded)) return;

  const absolute = path.resolve(
    path.dirname(fileURLToPath(ctx.fileURL)),
    decoded,
  );
  const placeholder = await placeholderForFile(absolute);
  const format: SourceFormat = ctx.sourceFormat === "mdx" ? "mdx" : "markdown";
  const metadata = await sharp(absolute).metadata();
  const properties = bodyImageProperties(
    placeholder,
    format,
    sourceHasToc(ctx.source),
    metadata.width && metadata.height
      ? { width: metadata.width, height: metadata.height }
      : undefined,
  );

  ctx.setProperty(node, "widths", properties.widths);
  ctx.setProperty(node, "sizes", properties.sizes);
  const previous =
    typeof node.properties?.style === "string" ? node.properties.style : "";
  ctx.setProperty(
    node,
    "style",
    previous ? `${previous};${properties.style}` : properties.style,
  );
}

function insideCode(node: unknown, ctx: ImageVisitorContext): boolean {
  let current = node;
  for (let depth = 0; depth < 20; depth += 1) {
    const parent = ctx.parent(current);
    if (!parent) return false;
    if (
      parent.type === "element" &&
      (parent.tagName === "pre" || parent.tagName === "code")
    ) {
      return true;
    }
    current = parent;
  }
  return false;
}
