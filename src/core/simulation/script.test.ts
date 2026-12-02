import { describe, expect, it } from "vitest";
import { createRandom } from "../time/random";
import { SIMULATION_CONFIG } from "./config";
import { buildScript } from "./script";
import { DEMO_GENOMES } from "../../demo/genomes";

const build = (seed = 7) => buildScript(SIMULATION_CONFIG, createRandom(seed), DEMO_GENOMES);
const instant = (item: ReturnType<typeof build>[number]): number =>
  "at" in item ? item.at.getTime() : Number.NaN;

describe("buildScript", () => {
  it("is deterministic for a seed and ordered by instant", () => {
    const a = build(3);
    expect(a).toEqual(build(3));
    const times = a.map(instant);
    expect(times.every((t, i) => i === 0 || t >= times[i - 1]!)).toBe(true);
    expect(new Date(times[0]!).toISOString()).toBe(SIMULATION_CONFIG.start);
  });

  it("ticks every minute and ends on a tick after everything closed", () => {
    const script = build();
    expect(script.filter((i) => i.kind === "tick")).toHaveLength(SIMULATION_CONFIG.days * 1440 + 1);
    expect(script.at(-1)?.kind).toBe("tick");
  });

  it("balances windows and ends every started Task", () => {
    const script = build();
    const count = (pred: (i: (typeof script)[number]) => boolean) => script.filter(pred).length;
    const started = count((i) => i.kind === "kit" && i.type === "taskStarted");
    const ended = count((i) => i.kind === "kit" && (i.type === "taskFinished" || i.type === "abandoned"));
    expect(started).toBe(SIMULATION_CONFIG.user.sessions.length - 0 - droppedSessions());
    expect(ended).toBe(started);
    expect(count((i) => i.kind === "window" && i.action === "opened")).toBe(
      count((i) => i.kind === "window" && i.action === "closed"),
    );
  });

  it("emits the night edits and no session for a dropped species after its day", () => {
    const script = build();
    expect(script.filter((i) => i.kind === "editGene")).toHaveLength(SIMULATION_CONFIG.user.nightDimEdits.length);
    const lastDay = SIMULATION_CONFIG.user.dropAfterDay["dev-news"];
    const limit = Date.parse(SIMULATION_CONFIG.start) + (lastDay + 1) * 86_400_000;
    const late = script.filter((i) => i.kind === "window" && i.species === "dev-news" && i.at.getTime() >= limit);
    expect(late).toHaveLength(0);
  });
});

function droppedSessions(): number {
  const limit = SIMULATION_CONFIG.user.dropAfterDay["dev-news"];
  return SIMULATION_CONFIG.user.sessions.filter((s) => s.species === "dev-news" && s.day > limit).length;
}
