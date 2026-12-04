import { describe, expect, it } from "vitest";
import en from "../../i18n/en.json";
import es from "../../i18n/es.json";
import requests from "../../demo/requests.json";
import { detectLookIntent } from "./look-intent";

// Literal copy of VISUAL_DEMO_REQUEST: core must not import from src/pages.
const VISUAL_DEMO_REQUEST = "make it feel like a library at night";

const chips = (catalog: Record<string, string>) =>
  Object.entries(catalog)
    .filter(([key]) => key.startsWith("request-bar.suggestion-"))
    .map(([, value]) => value);

describe("detectLookIntent", () => {
  it.each([
    ["a forest-at-night wallpaper", "en"],
    ["un fondo de pantalla de bosque de noche", "es"],
    ["make it feel like a library", "en"],
    ["que se sienta como el mar", "es"],
    ["modo oscuro", "es"],
    ["make everything bigger", "en"],
    ["I have a tremor, it's hard to tap", "en"],
    ["my eyes are low vision", "en"],
    ["less motion please, motion sickness", "en"],
    ["I have dyslexia", "en"],
    ["Letra más grande", "es"],
    ["me cuesta leer", "es"],
    ["tengo temblor en mis manos", "es"],
    ["no veo bien, baja visión", "es"],
    ["menos movimiento, me mareo", "es"],
    ["soy sordo", "es"],
  ] as const)("%s is look", (text, lang) => {
    expect(detectLookIntent(text, lang)).toBe("look");
  });

  it.each([
    ["a theme park checklist", "en"],
    ["una app de notas por tema", "es"],
  ] as const)("%s is app", (text, lang) => {
    expect(detectLookIntent(text, lang)).toBe("app");
  });

  it("treats every demo request as app", () => {
    for (const { text } of requests as { text: string }[]) {
      expect(detectLookIntent(text, "en"), text).toBe("app");
      expect(detectLookIntent(text, "es"), text).toBe("app");
    }
  });

  it("treats every Suggestion_Chip as app in both languages", () => {
    const all = [...chips(en as Record<string, string>), ...chips(es as Record<string, string>)];
    expect(all.length).toBeGreaterThanOrEqual(6);
    for (const text of all) {
      expect(detectLookIntent(text, "en"), text).toBe("app");
      expect(detectLookIntent(text, "es"), text).toBe("app");
    }
  });

  it("treats the Visual_Demo_Request as look", () => {
    expect(detectLookIntent(VISUAL_DEMO_REQUEST, "en")).toBe("look");
  });
});
