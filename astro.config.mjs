// @ts-check
import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import vercel from "@astrojs/vercel";
import tailwindcss from "@tailwindcss/vite";
import clayosPwa from "./scripts/pwa-integration.ts";

// https://astro.build/config
export default defineConfig({
  // Pages are static. API routes in `src/pages/api/` opt in to on-demand rendering per
  // route (`prerender = false`), so the output mode stays `static`. Their functions get
  // up to 60 seconds, enough for a model call plus one repair attempt.
  output: "static",
  adapter: vercel({ maxDuration: 60 }),
  integrations: [react(), clayosPwa()],
  vite: {
    plugins: [tailwindcss()],
  },
});
