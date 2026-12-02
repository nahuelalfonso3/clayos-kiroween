import type { APIRoute } from "astro";
import en from "../i18n/en.json";
import { DEFAULT_VISUAL_GENOME } from "../core/visual";
import { buildManifest } from "./_pwa/manifest";

export const prerender = true;

export const GET: APIRoute = () =>
  new Response(
    JSON.stringify(
      buildManifest({
        description: en["landing.tagline"],
        ground: DEFAULT_VISUAL_GENOME.colors.ground,
      }),
    ),
    { headers: { "Content-Type": "application/manifest+json" } },
  );
