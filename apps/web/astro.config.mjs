import { defineConfig, fontProviders } from "astro/config";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import solidJs from "@astrojs/solid-js";
import tailwindcss from "@tailwindcss/vite";
import expressiveCode from "astro-expressive-code";
import { satteri } from "@astrojs/markdown-satteri";
import { postBodyImagePlugin } from "./src/lib/postBodyImages.ts";

const variableLatin = {
  weights: ["100 900"],
  styles: ["normal", "italic"],
  subsets: ["latin"],
};

// https://astro.build/config
export default defineConfig({
  site: "https://rjwilson.dev",
  // One response paints the first screen. The shared sheet is about 18 KB
  // raw, over Vite's inline limit, so the default leaves it render-blocking.
  build: {
    inlineStylesheets: "always",
  },
  integrations: [
    // Expressive Code before MDX so fenced blocks in `.md` and `.mdx` both
    // get the same themes. Solid registers the island renderer for MDX.
    expressiveCode({
      // Light is the base theme. `.dark` on <html> selects the dark theme.
      // The media query would ignore a manual light choice, so it stays off.
      themes: ["github-light", "github-dark"],
      useDarkModeMediaQuery: false,
      themeCssSelector: (theme) => (theme.type === "dark" ? ".dark" : false),
      styleOverrides: {
        borderRadius: "0.375rem",
        codeFontFamily: "var(--font-geist-mono), ui-monospace, monospace",
      },
    }),
    solidJs(),
    mdx(),
    sitemap({
      filter: (page) => !page.includes("/404") && !page.includes("/demos/"),
    }),
  ],
  image: {
    // WebP 80 and AVIF 50 match the sizes measured for the image HLD.
    // A per-image `quality` would override both, so the formats stay here.
    service: {
      config: {
        webp: { quality: 80 },
        avif: { quality: 50 },
      },
    },
  },
  markdown: {
    processor: satteri({
      hastPlugins: [postBodyImagePlugin()],
    }),
  },
  vite: {
    plugins: [tailwindcss()],
  },
  fonts: [
    {
      provider: fontProviders.fontsource(),
      name: "Geist",
      cssVariable: "--font-geist",
      fallbacks: ["sans-serif"],
      ...variableLatin,
    },
    {
      provider: fontProviders.fontsource(),
      name: "Fraunces",
      cssVariable: "--font-fraunces",
      fallbacks: ["serif"],
      ...variableLatin,
    },
    {
      provider: fontProviders.fontsource(),
      name: "Geist Mono",
      cssVariable: "--font-geist-mono",
      fallbacks: ["monospace"],
      ...variableLatin,
    },
  ],
  // Keep Astro 5's HTML-aware spacing. The v7 default (`"jsx"`) drops
  // whitespace between inline elements that sit on separate lines.
  compressHTML: true,
  prefetch: true,
});
