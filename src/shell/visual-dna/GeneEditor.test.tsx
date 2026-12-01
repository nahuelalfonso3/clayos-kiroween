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
