import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");
const agent = readFileSync(join(ROOT, ".kiro/agents/demo-keeper.md"), "utf8");

describe("demo-keeper agent: desktop checks (Requirement 8.2)", () => {
  it("checks that user apps show as Desktop_Icons", () => {
    expect(agent).toContain("npm test -- src/shell/desktop/Desktop.icons.test.tsx");
    expect(existsSync(join(ROOT, "src/shell/desktop/Desktop.icons.test.tsx"))).toBe(true);
  });

  it("checks that the Judge_Tour opens the Launcher", () => {
    expect(agent).toContain("npm test -- src/shell/desktop/Desktop.tour.test.tsx");
    expect(agent).toContain("Ask for an app opens the Launcher with the field focused");
    const tour = readFileSync(join(ROOT, "src/shell/desktop/Desktop.tour.test.tsx"), "utf8");
    expect(tour).toContain("Ask for an app opens the Launcher with the field focused");
  });

  it("checks the default wallpaper passes AA", () => {
    expect(agent).toContain("wallpaperLegibility(DEFAULT_VISUAL_GENOME)");
    expect(agent).toContain("`bare`");
    expect(agent).toContain("ink/wallpaper");
    expect(existsSync(join(ROOT, "src/core/visual/wallpaper.test.ts"))).toBe(true);
  });

  it("words the visual-cache check as including the wallpaper check", () => {
    expect(agent).toContain("accepted by Visual_Acceptance, including the wallpaper check");
  });

  it("keeps the new checks after the existing ones", () => {
    expect(agent.indexOf("8. No custom cursor")).toBeLessThan(agent.indexOf("9. The demo profile"));
  });
});
