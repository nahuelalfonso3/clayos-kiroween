import { describe, expect, it } from "vitest";
import { loadEnvironmentState } from "../environments/records";
import { planEdit } from "./edit";
import { listFacts } from "./facts";
import { applyPlan } from "./plan";
import { buildProfile, LIBRARY, OPTIONS } from "./testing/profile-fixture";

describe("planEdit (Requirements 10.3 to 10.8)", () => {
  it("editing a Morning App_Habit to Night writes the App_Rule and removes the Morning uses", () => {
    const records = buildProfile();
    const plan = planEdit(records, "app-habit:workout:morning", { kind: "app-habit", environment: "night" }, OPTIONS);

    expect(plan.removes.map((r) => r.id).sort()).toEqual([
      "use:morning:2026-11-22:workout",
      "use:morning:2026-11-23:workout",
      "use:morning:2026-11-24:workout",
    ]);
    const after = applyPlan(records, plan);
    expect(after["environment-use"].some((r) => r["species"] === "workout")).toBe(false);
    expect(loadEnvironmentState(after.environment, OPTIONS.now).appRules["workout"]).toEqual({
      environment: "night",
      setAt: OPTIONS.now.toISOString(),
    });
  });

  it("editing a Look_Habit sets by: edit and the fact becomes Set by you", () => {
    const records = buildProfile();
    const plan = planEdit(records, "look-habit:home", { kind: "look-habit", generationId: LIBRARY.id }, OPTIONS);
    const after = applyPlan(records, plan);

    expect(loadEnvironmentState(after.environment, OPTIONS.now).homeLook).toEqual({
      generationId: LIBRARY.id,
      setAt: OPTIONS.now.toISOString(),
      by: "edit",
    });
    const fact = listFacts(after, OPTIONS).find((f) => f.id === "look-habit:home");
    expect(fact?.source).toBe("set-by-you");
    expect(fact?.subject).toMatchObject({ generationId: LIBRARY.id });
  });

  it("returns an empty plan for an edit of a look-signal fact", () => {
    const plan = planEdit(
      buildProfile(),
      "look-signal:sig-1",
      { kind: "look-habit", generationId: LIBRARY.id },
      OPTIONS,
    );
    expect(plan).toEqual({ removes: [], puts: [] });
  });
});
