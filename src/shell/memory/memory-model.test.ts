import { describe, expect, it } from "vitest";
import { listFacts } from "../../core/memory";
import { buildProfile, OPTIONS } from "../../core/memory/testing/profile-fixture";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { FACT_KIND_ORDER, buildMemoryModel, type MemoryModelContext } from "./memory-model";

const t = createTranslator(en);
const names: Record<string, string> = {
  "visual-night-1": "Night one",
  "visual-night-2": "Night two",
  "visual-dusk": "Dusk",
  "visual-library": "Library",
  "visual-arcilla-viva": "Arcilla viva",
};
const ctx: MemoryModelContext = {
  t,
  locale: "en",
  timeZone: "UTC",
  appTitle: (species) => (species === "spending" ? "Spending" : species),
  generationName: (id) => names[id] ?? null,
};
const facts = listFacts(buildProfile(), OPTIONS);

describe("buildMemoryModel", () => {
  it("groups in Fact_Kind order and lists each group newest first (8.2)", () => {
    const model = buildMemoryModel(facts, ctx);
    const kinds = model.groups.map((g) => g.kind);
    expect(kinds).toEqual(FACT_KIND_ORDER.filter((k) => kinds.includes(k)));
    expect(model.empty).toBe(false);
    for (const group of model.groups) {
      const dates = group.facts.map((f) => f.fact.date);
      expect(dates).toEqual([...dates].sort().reverse());
    }
    const signals = model.groups.find((g) => g.kind === "look-signal")!;
    expect(signals.facts.map((f) => f.id)).toEqual(["look-signal:sig-1", "look-signal:sig-2", "look-signal:sig-3"]);
  });

  it("prints dates through Intl", () => {
    const model = buildMemoryModel(facts, ctx);
    const view = model.groups.find((g) => g.kind === "look-signal")!.facts[0]!;
    const expected = new Intl.DateTimeFormat("en", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: "UTC",
    }).format(new Date(view.fact.date));
    expect(view.date).toBe(expected);
    expect(view.date).toContain("Nov");
  });

  it("marks only app-habit and look-habit facts editable (9.1)", () => {
    const model = buildMemoryModel(facts, ctx);
    for (const view of model.groups.flatMap((g) => g.facts)) {
      expect(view.editable).toBe(view.kind === "app-habit" || view.kind === "look-habit");
    }
    expect(model.groups.flatMap((g) => g.facts).some((v) => v.editable)).toBe(true);
  });

  it("names the looks that go in a Look_Proposal confirmation (10.2)", () => {
    const model = buildMemoryModel(facts, ctx);
    const proposal = model.groups.find((g) => g.kind === "look-proposal")!.facts[0]!;
    const goneNames = proposal.fact.derived.flatMap((d) => (d.kind === "generation" ? [d.name] : []));
    expect(goneNames.length).toBeGreaterThan(0);
    for (const name of goneNames) expect(proposal.confirm).toContain(name);
  });

  it("is empty with no facts", () => {
    expect(buildMemoryModel([], ctx)).toEqual({ groups: [], empty: true });
  });
});
