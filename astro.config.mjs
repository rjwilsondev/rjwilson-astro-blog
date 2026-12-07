import { defineConfig, fontProviders } from "astro/config";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";

const variableLatin = {
  weights: ["100 900"],
  styles: ["normal", "italic"],
  subsets: ["latin"],
};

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
