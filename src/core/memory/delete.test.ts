import { describe, expect, it } from "vitest";
import { loadEnvironmentState } from "../environments/records";
import { SelectionRecordSchema } from "../evolution/records";
import { fromRecords } from "../evolution/records";
import { timeRecovered } from "../evolution/time-recovered";
import { LookSignalSchema } from "../visual/look-signal";
import { detectLook } from "../visual/look-detector";
import { loadLineage } from "../visual/visual-records";
import { planDeletion } from "./delete";
import { applyPlan } from "./plan";
import type { ProfileRecords } from "./types";
import { ARCILLA, buildProfile, DUSK, NIGHT_1, NIGHT_2, OPTIONS } from "./testing/profile-fixture";

const evolutionOf = (records: ProfileRecords) =>
  fromRecords({ specimens: records.specimens, tasks: records.tasks, selections: records.selections });

describe("planDeletion (Requirements 9.3, 9.5, 9.6)", () => {
  it("forgets a Fitness_Pattern but keeps every Specimen and lineage edge", () => {
    const records = buildProfile();
    const after = applyPlan(records, planDeletion(records, "fitness-pattern:spending", OPTIONS));

    expect(after.tasks).toEqual([]);
    expect(after.specimens.map((s) => s.id)).toEqual(records.specimens.map((s) => s.id));
    expect(after.specimens.map((s) => (s["genome"] as { parents: string[] }).parents)).toEqual(
      records.specimens.map((s) => (s["genome"] as { parents: string[] }).parents),
    );

    expect(after.selections).toHaveLength(1);
    const selection = SelectionRecordSchema.parse(after.selections[0]);
    expect(selection).toMatchObject({ forgotten: true, sentence: OPTIONS.t("memory.forgotten.selection") });
    expect(after.selections[0]).not.toHaveProperty("incumbentSummary");
  });

  it("leaves timeRecovered with none of the species' Tasks", () => {
    const records = buildProfile();
    expect(timeRecovered(evolutionOf(records))).toBe(30_000);
    const after = applyPlan(records, planDeletion(records, "fitness-pattern:spending", OPTIONS));
    expect(timeRecovered(evolutionOf(after))).toBe(0);
  });

  it("deleting a Look_Signal leaves detectLook with nothing to count from it", () => {
    const records = { ...buildProfile(), visuals: [] };
    const signalsOf = (r: ProfileRecords) => r["look-signals"].map((s) => LookSignalSchema.parse(s));
    const detect = (r: ProfileRecords) =>
      detectLook({ signals: signalsOf(r), current: ARCILLA, past: [], now: OPTIONS.now, timeZone: "UTC" });

    expect(detect(records)?.pattern).toBe("night-dimming");
    const after = applyPlan(records, planDeletion(records, "look-signal:sig-1", OPTIONS));
    expect(after["look-signals"].map((s) => s.id)).toEqual(["sig-2", "sig-3"]);
    expect(detect(after)).toBeNull();
  });

  it("deleting the proposal behind the current generation makes the nearest remaining ancestor current", () => {
    const records = buildProfile();
    const proposalId = records.visuals.find((r) => r["kind"] === "proposal")!.id;
    expect(loadLineage(OPTIONS.shipped, records.visuals).currentId).toBe(NIGHT_2.id);

    const after = applyPlan(records, planDeletion(records, `look-proposal:${proposalId}`, OPTIONS));
    const lineage = loadLineage(OPTIONS.shipped, after.visuals);
    expect(lineage.currentId).toBe(DUSK.id);
    expect(lineage.generations.some((g) => g.genome.id === NIGHT_1.id || g.genome.id === NIGHT_2.id)).toBe(false);
    expect(lineage.proposals).toEqual([]);
  });

  it("deleting a Look_Habit leaves the current look unchanged", () => {
    const records = buildProfile();
    const after = applyPlan(records, planDeletion(records, "look-habit:home", OPTIONS));

    const before = loadEnvironmentState(records.environment, OPTIONS.now);
    const state = loadEnvironmentState(after.environment, OPTIONS.now);
    expect(state.homeLook).toBeNull();
    expect(state.lookHabits).toEqual(before.lookHabits);
    expect(after.visuals).toEqual(records.visuals);
    expect(loadLineage(OPTIONS.shipped, after.visuals).currentId).toBe(
      loadLineage(OPTIONS.shipped, records.visuals).currentId,
    );
  });
});
