import { describe, expect, it } from "vitest";
import { buildVisualContext, buildVisualFixedPrompt, VISUAL_FIXED_PROMPT } from "./prompt";
import { DEFAULT_VISUAL_GENOME } from "../../../core/visual/default";

/** **Validates: Requirements 5.7** */
describe("visual Fixed_Prompt wallpaper guidance", () => {
  it.each(["wallpaper.kind", "wallpaper.from", "wallpaper.to", "wallpaper.angle", "wallpaper.pattern"])(
    "lists the gene path %s",
    (path) => {
      expect(VISUAL_FIXED_PROMPT).toContain(`- ${path}\n`);
    },
  );

  it("carries the wallpaper rule, with ink legibility and the plate", () => {
    expect(VISUAL_FIXED_PROMPT).toContain("Wallpaper rule:");
    expect(VISUAL_FIXED_PROMPT).toContain("4.5:1");
    expect(VISUAL_FIXED_PROMPT).toContain("plate");
  });

  it("includes the shipped wallpapers in the examples", () => {
    for (const pattern of ["grain", "topography", "lines"]) {
      expect(VISUAL_FIXED_PROMPT).toContain(`"pattern": "${pattern}"`);
    }
  });

  it("stays byte-identical across calls and requests", () => {
    buildVisualContext({ genome: DEFAULT_VISUAL_GENOME, request: "zebra stripes please" });
    expect(buildVisualFixedPrompt()).toBe(VISUAL_FIXED_PROMPT);
    expect(VISUAL_FIXED_PROMPT).not.toContain("zebra stripes please");
  });
});
