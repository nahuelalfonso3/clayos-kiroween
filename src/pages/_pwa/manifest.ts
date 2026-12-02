/** Pure Web_Manifest builder (Requirements 4.1, 4.2, 4.3, 4.5). */

export interface ManifestIcon {
  readonly src: string;
  readonly sizes: string;
  readonly type: string;
  readonly purpose: "any" | "maskable";
}

export interface WebManifest {
  readonly name: string;
  readonly short_name: string;
  readonly description: string;
  readonly start_url: string;
  readonly scope: string;
  readonly display: "fullscreen";
  readonly display_override: readonly ["fullscreen", "standalone"];
  readonly theme_color: string;
  readonly background_color: string;
  readonly icons: readonly ManifestIcon[];
}

export interface ManifestInput {
  readonly description: string;
  readonly ground: string;
}

export function buildManifest({ description, ground }: ManifestInput): WebManifest {
  return {
    name: "ClayOS",
    short_name: "ClayOS",
    description,
    start_url: "/os",
    scope: "/",
    display: "fullscreen",
    display_override: ["fullscreen", "standalone"],
    theme_color: ground,
    background_color: ground,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
