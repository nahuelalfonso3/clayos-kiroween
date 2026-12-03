// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FONT_CATALOG, VISUAL_GENE_BOUNDS, type GeneTileId, type VisualGenome } from "../../core/visual";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { GeneEditor } from "./GeneEditor";
import type { LookHost } from "./look-host";
import { SHIPPED_GENERATIONS } from "./shipped-generations";

const t = createTranslator(en);
const arcilla = SHIPPED_GENERATIONS[0]!;
const unlocked: VisualGenome = { ...arcilla, locked: [] };

type Host = Pick<LookHost, "editGene" | "setGeneLock">;

function setup(tile: GeneTileId, genome: VisualGenome, editGene?: Host["editGene"]) {
  const host: Host = {
    editGene: vi.fn(editGene ?? (() => ({ kind: "accepted" as const, genome }))),
    setGeneLock: vi.fn(),
  };
  render(
    <GeneEditor t={t} locale="en" genome={genome} tile={tile} host={host} onDraft={() => {}} onClose={() => {}} />,
  );
  return host;
}

const input = (label: string) => screen.getByLabelText(`${label} value`) as HTMLInputElement | HTMLSelectElement;
const apply = (label: string) => fireEvent.click(screen.getByRole("button", { name: `Apply ${label}` }));

afterEach(cleanup);

describe("GeneEditor inputs", () => {
  it("offers a text input for a color gene", () => {
    setup("ink", unlocked);
    const field = input("Ink") as HTMLInputElement;
    expect(field.type).toBe("text");
    expect(field.value).toBe(unlocked.colors.ink);
  });

  it("offers the Font_Catalog in a select, the role's families first", () => {
    setup("type", unlocked);
    const select = input("Display font") as HTMLSelectElement;
    const options = Array.from(select.options).map((o) => o.value);
    expect(options).toHaveLength(FONT_CATALOG.length);
    const display = FONT_CATALOG.filter((f) => f.role === "display").map((f) => f.family);
    expect(options.slice(0, display.length)).toEqual(display);
  });

  it("offers selects for the bounds and bounded number inputs", () => {
    setup("corners", unlocked);
    const density = input("Density") as HTMLSelectElement;
    expect(Array.from(density.options).map((o) => o.value)).toEqual([...VISUAL_GENE_BOUNDS.density]);
    const radius = input("Corner radius") as HTMLInputElement;
    expect(radius.type).toBe("number");
    expect(radius.min).toBe(String(VISUAL_GENE_BOUNDS.radius.min));
    expect(radius.max).toBe(String(VISUAL_GENE_BOUNDS.radius.max));
  });
});

describe("GeneEditor refusals", () => {
  it("disables a locked gene and explains why", () => {
    setup("type", arcilla);
    expect((input("Display font") as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Apply Display font" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText(en["visual.editor.locked"]).length).toBeGreaterThan(0);
  });

  it("shows the contrast ratio rounded down", () => {
    setup("ink", unlocked, () => ({
      kind: "rejected",
      reason: { kind: "contrast", failing: [{ pair: ["ink", "surface"], ratio: 3.27 }] },
    }));
    apply("Ink");
    const alert = screen.getByRole("alert").textContent ?? "";
    expect(alert).toContain("would be 3.2:1; text needs 4.5:1.");
    expect(alert).toMatch(/Ink on surface would be 3\.2:1/);
  });

  it("shows the allowed form for an invalid color", () => {
    setup("ink", unlocked, () => ({ kind: "rejected", reason: { kind: "invalid", fields: [] } }));
    fireEvent.change(input("Ink"), { target: { value: "red" } });
    apply("Ink");
    expect(screen.getByRole("alert").textContent).toBe(en["visual.editor.form.color"]);
  });

  it("shows the allowed range for a number out of bounds", () => {
    setup("corners", unlocked, () => ({ kind: "rejected", reason: { kind: "bounds", paths: ["shape.radius"] } }));
    fireEvent.change(input("Corner radius"), { target: { value: "999" } });
    apply("Corner radius");
    const { min, max } = VISUAL_GENE_BOUNDS.radius;
    expect(screen.getByRole("alert").textContent).toBe(`Between ${min} and ${max}.`);
  });
});

describe("GeneEditor wallpaper rows", () => {
  const optionValues = (el: HTMLSelectElement) => Array.from(el.options).map((o) => o.value);

  it("offers kind and pattern selects over the bounds, with readable labels", () => {
    setup("wallpaper", unlocked);
    const kind = input("Wallpaper kind") as HTMLSelectElement;
    expect(optionValues(kind)).toEqual([...VISUAL_GENE_BOUNDS.wallpaper.kind]);
    expect(Array.from(kind.options).map((o) => o.textContent)).toContain("Gradient");
    const pattern = input("Wallpaper pattern") as HTMLSelectElement;
    expect(optionValues(pattern)).toEqual([...VISUAL_GENE_BOUNDS.wallpaper.pattern]);
    expect(Array.from(pattern.options).map((o) => o.textContent)).toContain("Topography");
  });

  it("offers a 0 to 360 number input for the angle", () => {
    setup("wallpaper", unlocked);
    const angle = input("Wallpaper angle (°)") as HTMLInputElement;
    expect(angle.type).toBe("number");
    expect(angle.min).toBe(String(VISUAL_GENE_BOUNDS.wallpaper.angle.min));
    expect(angle.max).toBe(String(VISUAL_GENE_BOUNDS.wallpaper.angle.max));
    expect(angle.step).toBe("1");
  });

  it("offers the 12 palette tokens plus Custom color for from and to", () => {
    setup("wallpaper", unlocked);
    const from = input("Wallpaper from") as HTMLSelectElement;
    expect(from.options).toHaveLength(13);
    expect(from.value).toBe("ground");
    expect(from.options[12]!.textContent).toBe("Custom color");
    expect((input("Wallpaper to") as HTMLSelectElement).value).toBe("accentSoft");
  });

  it("reveals the color input on Custom color and applies the hex through host.editGene", () => {
    const host = setup("wallpaper", unlocked);
    expect(screen.getAllByLabelText("Wallpaper from value")).toHaveLength(1);
    fireEvent.change(input("Wallpaper from"), { target: { value: "__custom__" } });
    const fields = screen.getAllByLabelText("Wallpaper from value");
    expect(fields).toHaveLength(2);
    fireEvent.change(fields[1]!, { target: { value: "#112233" } });
    apply("Wallpaper from");
    expect(host.editGene).toHaveBeenCalledWith({ path: "wallpaper.from", value: "#112233" }, "Wallpaper from");
  });

  it("applies a palette token, the kind and the angle through host.editGene", () => {
    const host = setup("wallpaper", unlocked);
    fireEvent.change(input("Wallpaper to"), { target: { value: "life" } });
    apply("Wallpaper to");
    expect(host.editGene).toHaveBeenLastCalledWith({ path: "wallpaper.to", value: "life" }, "Wallpaper to");
    fireEvent.change(input("Wallpaper kind"), { target: { value: "pattern" } });
    apply("Wallpaper kind");
    expect(host.editGene).toHaveBeenLastCalledWith({ path: "wallpaper.kind", value: "pattern" }, "Wallpaper kind");
    fireEvent.change(input("Wallpaper angle (°)"), { target: { value: "90" } });
    apply("Wallpaper angle (°)");
    expect(host.editGene).toHaveBeenLastCalledWith(
      { path: "wallpaper.angle", value: 90 },
      "Wallpaper angle (°)",
    );
  });

  it("disables a locked wallpaper gene and toggles its lock through the host", () => {
    const host = setup("wallpaper", { ...unlocked, locked: ["wallpaper.kind"] });
    expect((input("Wallpaper kind") as HTMLSelectElement).disabled).toBe(true);
    expect((input("Wallpaper pattern") as HTMLSelectElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Unlock Wallpaper kind" }));
    expect(host.setGeneLock).toHaveBeenCalledWith("wallpaper.kind", false);
  });

  it("shows the contrast refusal for the wallpaper in words", () => {
    setup("wallpaper", unlocked, () => ({
      kind: "rejected",
      reason: { kind: "contrast", failing: [{ pair: ["ink", "wallpaper"], ratio: 2.9 }] },
    }));
    apply("Wallpaper to");
    expect(screen.getByRole("alert").textContent).toContain("2.9:1");
  });
});
