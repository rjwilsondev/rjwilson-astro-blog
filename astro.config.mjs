import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";

// https://astro.build/config
export default defineConfig({
  site: "https://rjwilson.dev",
  integrations: [
    sitemap({
      filter: (page) => !page.includes("/404"),
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
  // Keep Astro 5's HTML-aware spacing. The v7 default (`"jsx"`) drops
  // whitespace between inline elements that sit on separate lines.
  compressHTML: true,
  prefetch: true,
});
