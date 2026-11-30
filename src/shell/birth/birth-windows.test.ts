import { describe, expect, it } from "vitest";
import { DEMO_GENOMES } from "../../demo/genomes";
import type { NotYetAnswer } from "../../pages/api/_birth/birth-answer";
import {
  FORMING,
  birthWindowReducer,
  isFullyRevealed,
  revealedGenome,
  type BirthWindowState,
} from "./birth-windows";

const genome = DEMO_GENOMES[2]!;
const notYet: NotYetAnswer = {
  classification: "not yet",
  explanation: "I can't grow that one yet.",
  needs: "I'd need a messaging piece.",
  closest: "A contact list",
  origin: "model",
};

describe("birthWindowReducer", () => {
  it("goes from forming to born with nothing revealed, then reveals one block at a time up to the count", () => {
    let state: BirthWindowState = birthWindowReducer(FORMING, { type: "born", genome });
    expect(state).toEqual({ phase: "born", genome, revealed: 0 });
    for (let i = 1; i <= genome.blocks.length; i += 1) {
      state = birthWindowReducer(state, { type: "reveal" });
      expect(state).toMatchObject({ revealed: i });
    }
    expect(isFullyRevealed(state)).toBe(true);
    expect(birthWindowReducer(state, { type: "reveal" })).toBe(state);
  });

  it("goes from forming to not-yet, and saves and unsaves the unborn id", () => {
    const shown = birthWindowReducer(FORMING, { type: "not-yet", answer: notYet });
    expect(shown).toEqual({ phase: "not-yet", answer: notYet, savedId: null });
    const saved = birthWindowReducer(shown, { type: "saved", id: "unborn-1" });
    expect(saved).toMatchObject({ savedId: "unborn-1" });
    expect(birthWindowReducer(saved, { type: "unsaved" })).toMatchObject({ savedId: null });
  });

  it("ignores actions that do not fit the phase", () => {
    expect(birthWindowReducer(FORMING, { type: "reveal" })).toBe(FORMING);
    expect(birthWindowReducer(FORMING, { type: "saved", id: "x" })).toBe(FORMING);
    const born = birthWindowReducer(FORMING, { type: "born", genome });
    expect(birthWindowReducer(born, { type: "not-yet", answer: notYet })).toBe(born);
    expect(birthWindowReducer(born, { type: "born", genome })).toBe(born);
  });

  it("closes from any phase and stays closed", () => {
    const closed = birthWindowReducer(FORMING, { type: "close" });
    expect(closed).toEqual({ phase: "closed" });
    expect(birthWindowReducer(closed, { type: "born", genome })).toBe(closed);
    expect(birthWindowReducer(birthWindowReducer(FORMING, { type: "born", genome }), { type: "close" })).toEqual(closed);
  });
});

describe("revealedGenome", () => {
  it("keeps the first n blocks with their ids and clamps negatives to none", () => {
    expect(revealedGenome(genome, 1).blocks.map((b) => b.id)).toEqual([genome.blocks[0]!.id]);
    expect(revealedGenome(genome, -3).blocks).toEqual([]);
    expect(revealedGenome(genome, 99).blocks).toHaveLength(genome.blocks.length);
  });
});
