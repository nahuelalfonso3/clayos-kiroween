// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { toEnvironmentRecord, loadEnvironmentState } from "../../core/environments";
import { DEFAULT_VISUAL_GENOME } from "../../core/visual";
import { harness } from "./test-harness";

// Requirements 2.2, 2.3, 4.1, 4.2, 4.3, 4.5, 4.6, 7.1, 7.3, 7.5, 7.6, 7.9, 7.10, 7.12.
const NIGHT = "2025-03-07T22:00:00.000Z";
const MORNING = "2025-03-08T07:00:00.000Z";

function stored(over: Record<string, unknown>): unknown[] {
  const base = loadEnvironmentState([], new Date(NIGHT));
  return [toEnvironmentRecord({ ...base, ...over } as typeof base)];
}

describe("EnvironmentHost", () => {
  it("opening for the first time at 22:00 applies Night and Dusk silently, with nothing to undo", () => {
    const h = harness({ now: NIGHT });
    expect(h.host.getState().state.current).toBe("night");
    expect(h.lookHost.getState().currentId).toBe("visual-dusk");
    expect(h.notes).toEqual([]);
    expect(h.host.getState().reason).toBeNull();
  });

  it("opening with Everyday stored at midday, when no app moves, posts nothing", () => {
    const h = harness({
      now: "2025-03-07T12:00:00.000Z",
      environment: stored({ current: "morning", since: "2025-03-07T07:00:00.000Z" }),
    });
    expect(h.host.getState().state.current).toBe("everyday");
    expect(h.notes).toEqual([]);
  });

  it("a later switch to Night still posts one Notification with an Undo", () => {
    const h = harness({ now: "2025-03-07T12:00:00.000Z" });
    h.setNow(NIGHT);
    h.tick();
    expect(h.host.getState().state.current).toBe("night");
    expect(h.lookHost.getState().currentId).toBe("visual-dusk");
    expect(h.notes).toHaveLength(1);
    expect(h.notes[0]!.id).toMatch(/^env-switch-/);
    expect(h.notes[0]!.undo).toBeTypeOf("function");
  });

  it("opening with Night stored at 22:00 keeps since and posts nothing", () => {
    const since = "2025-03-07T21:00:00.000Z";
    const h = harness({ now: NIGHT, environment: stored({ current: "night", since }) });
    expect(h.host.getState().state.current).toBe("night");
    expect(h.host.getState().state.since).toBe(since);
    expect(h.notes).toEqual([]);
  });

  it("a minute tick into Morning dismisses the Night Notification and posts a new one", () => {
    const h = harness({ now: "2025-03-07T12:00:00.000Z" });
    h.setNow(NIGHT);
    h.tick();
    const nightId = h.notes[0]!.id;
    h.setNow(MORNING);
    h.tick();
    expect(h.host.getState().state.current).toBe("morning");
    expect(h.dismissed).toEqual([nightId]);
    expect(h.notes).toHaveLength(2);
    expect(h.notes[1]!.id).not.toBe(nightId);
  });

  it("Undo restores Everyday and Arcilla viva, and the next tick keeps Everyday", () => {
    const h = harness({ now: "2025-03-07T12:00:00.000Z" });
    h.setNow(NIGHT);
    h.tick();
    h.notes[0]!.undo!();
    expect(h.host.getState().state.current).toBe("everyday");
    expect(h.lookHost.getState().currentId).toBe(DEFAULT_VISUAL_GENOME.id);
    h.setNow("2025-03-07T22:01:00.000Z");
    h.tick();
    expect(h.host.getState().state.current).toBe("everyday");
    expect(h.notes).toHaveLength(1);
  });

  it("Undo after a hand edit keeps the look and posts the too-late line", () => {
    const h = harness({ now: "2025-03-07T12:00:00.000Z" });
    h.setNow(NIGHT);
    h.tick();
    h.lookHost.editGene({ path: "colors.accent", value: "#8F4A28" }, "Accent");
    const editedId = h.lookHost.getState().currentId;
    h.notes[0]!.undo!();
    expect(h.host.getState().state.current).toBe("everyday");
    expect(h.lookHost.getState().currentId).toBe(editedId);
    expect(h.notes.some((n) => n.id.startsWith("look-note-too-late-"))).toBe(true);
  });

  it("a lock on colors.ground keeps the look with an explanation naming Ground", () => {
    const h = harness({ now: "2025-03-07T12:00:00.000Z" });
    h.lookHost.setGeneLock("colors.ground", true);
    h.setNow(NIGHT);
    h.tick();
    expect(h.host.getState().state.current).toBe("night");
    expect(h.lookHost.getState().currentId).toBe(DEFAULT_VISUAL_GENOME.id);
    const note = h.notes.at(-1)!;
    expect(note.explanation).toContain("Ground");
  });

  it("a restore during Night sets Night's Look_Habit and its Look_Undo puts the old habit back", () => {
    const old = { generationId: "visual-arcilla-viva", setAt: "2025-03-01T22:00:00.000Z", by: "edit" };
    const h = harness({ now: NIGHT, environment: stored({ current: "night", since: NIGHT, lookHabits: { night: old } }) });
    h.lookHost.restore("visual-dusk");
    expect(h.host.getState().state.lookHabits.night?.generationId).toBe("visual-dusk");
    const note = h.notes.find((n) => n.undo !== undefined)!;
    note.undo!();
    expect(h.host.getState().state.lookHabits.night).toEqual(old);
  });

  it("featured lists an app with 3 Morning Tasks first in Morning", () => {
    const h = harness({
      now: MORNING,
      uses: () => [{ species: "workout", environment: "morning", day: "2025-03-08", count: 3, lastAt: MORNING }],
      installed: () => [
        { species: "journal", environments: [] },
        { species: "workout", environments: [] },
      ],
    });
    expect(h.host.getState().featured[0]).toBe("workout");
  });
});
