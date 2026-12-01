import { describe, expect, it } from "vitest";
import { acceptVisual } from "./acceptance";
import { checkAa } from "./contrast";
import { DEFAULT_VISUAL_GENOME } from "./default";
import { detectLook } from "./look-detector";
import type { LookSignal } from "./look-signal";
import { relativeLuminance } from "./contrast";
import type { VisualGenome } from "./schema";
import { VISUAL_EVOLUTION_CONFIG, type VisualEvolutionConfig } from "./visual-evolution-config";

const ZONES = [
  { zone: "UTC", offsetHours: 0 },
  { zone: "America/Argentina/Buenos_Aires", offsetHours: -3 },
] as const;

const DAY_MS = 86_400_000;

/** Arcilla viva with its locks cleared, so text and night tests can fire. */
function open(mutate?: (g: VisualGenome) => void): VisualGenome {
  const genome = structuredClone(DEFAULT_VISUAL_GENOME) as VisualGenome;
  genome.locked = [];
  mutate?.(genome);
  return genome;
}

describe.each(ZONES)("detectLook in $zone", ({ zone, offsetHours }) => {
  /** The instant of local `2026-11-<day> hh:mm` (days may overflow into December). */
  const local = (day: number, hour: number, minute = 0): Date =>
    new Date(Date.UTC(2026, 10, day, hour - offsetHours, minute));

  let counter = 0;
  const dimming = (at: Date): LookSignal => ({
    id: `d${(counter += 1)}`,
    at: at.toISOString(),
    groundLuminanceDelta: -0.5,
    scaleDelta: 0,
  });
  const enlarging = (at: Date): LookSignal => ({
    id: `e${(counter += 1)}`,
    at: at.toISOString(),
    groundLuminanceDelta: 0,
    scaleDelta: 0.125,
  });

  const now = local(30, 12);
  const run = (
    signals: LookSignal[],
    current: VisualGenome = open(),
    extra: { past?: { pattern: "night-dimming" | "text-enlarging"; at: string }[]; config?: VisualEvolutionConfig; now?: Date } = {},
  ) => detectLook({ signals, current, past: extra.past ?? [], now: extra.now ?? now, timeZone: zone, config: extra.config });

  const threeNights = () => [dimming(local(26, 22)), dimming(local(27, 22)), dimming(local(28, 22))];

  describe("night-dimming (Requirements 12.2, 12.4, 12.5, 12.6, 12.7)", () => {
    it("fires at 3 distinct nights but not 2", () => {
      expect(run(threeNights())?.pattern).toBe("night-dimming");
      expect(run(threeNights().slice(0, 2))).toBeNull();
    });

    it("counts 23:30 and 01:10 the next morning as one night", () => {
      const twoNights = [dimming(local(26, 23, 30)), dimming(local(27, 1, 10)), dimming(local(28, 22))];
      expect(run(twoNights)).toBeNull();
      const proposal = run([...twoNights, dimming(local(29, 21, 30))]);
      expect(proposal?.counts).toEqual({ nights: 3 });
    });

    it("excludes a signal exactly 7 days old", () => {
      const at = local(30, 22);
      const nowLate = new Date(at.getTime());
      const old = dimming(new Date(at.getTime() - 7 * DAY_MS));
      const rest = [dimming(new Date(at.getTime() - 2 * DAY_MS)), dimming(new Date(at.getTime() - 1 * DAY_MS))];
      expect(run([old, ...rest], open(), { now: nowLate })).toBeNull();
      const fresh = dimming(new Date(at.getTime() - 6 * DAY_MS));
      expect(run([fresh, ...rest], open(), { now: nowLate })?.pattern).toBe("night-dimming");
    });

    it("ignores dimming signals made in daytime", () => {
      const day = [dimming(local(26, 14)), dimming(local(27, 14)), dimming(local(28, 14))];
      expect(run(day)).toBeNull();
    });

    it("lowers ground and surface luminance on Arcilla viva and keeps AA", () => {
      const current = open();
      const proposal = run(threeNights(), current);
      expect(proposal?.name).toBe("Dimmed night");
      expect(proposal?.changes.map((c) => c.path)).toEqual(["colors.ground", "colors.surface"]);
      const [ground, surface] = proposal?.changes.map((c) => c.value as string) ?? [];
      expect(relativeLuminance(ground)).toBeLessThan(relativeLuminance(current.colors.ground));
      expect(relativeLuminance(surface)).toBeLessThan(relativeLuminance(current.colors.surface));
      const candidate = structuredClone(current);
      candidate.colors.ground = ground as string;
      candidate.colors.surface = surface as string;
      expect(checkAa(candidate).pass).toBe(true);
    });

    it("steps to a weaker dim factor when the strongest fails AA", () => {
      const current = open();
      const proposal = run(threeNights(), current);
      const strongest = structuredClone(current);
      const scale = (c: string, f: number) =>
        `#${[1, 3, 5].map((i) => Math.round(Number.parseInt(c.slice(i, i + 2), 16) * f).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
      strongest.colors.ground = scale(current.colors.ground, 0.8);
      strongest.colors.surface = scale(current.colors.surface, 0.8);
      expect(checkAa(strongest).pass).toBe(false);
      expect(proposal?.changes[0]?.value).not.toBe(strongest.colors.ground);
      expect(proposal?.changes[1]?.value).not.toBe(strongest.colors.surface);
    });

    it("returns the weakest factor when every factor fails AA, and acceptVisual rejects it", () => {
      const current = open((g) => void (g.colors.muted = "#707070"));
      expect(checkAa(current).pass).toBe(true);
      const proposal = run(threeNights(), current);
      expect(proposal?.pattern).toBe("night-dimming");
      const candidate = structuredClone(current);
      for (const change of proposal?.changes ?? []) {
        if (change.path === "colors.ground") candidate.colors.ground = change.value as string;
        if (change.path === "colors.surface") candidate.colors.surface = change.value as string;
      }
      expect(checkAa(candidate).pass).toBe(false);
      // The weakest factor is 0.94.
      const weakest = (c: string) =>
        `#${[1, 3, 5].map((i) => Math.round(Number.parseInt(c.slice(i, i + 2), 16) * 0.94).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
      expect(candidate.colors.ground).toBe(weakest(current.colors.ground));
      const result = acceptVisual(current, candidate);
      expect(result.kind).toBe("rejected");
      if (result.kind === "rejected") expect(result.reason.kind).toBe("contrast");
    });

    it("is suppressed by a locked colors.ground", () => {
      expect(run(threeNights(), open((g) => void (g.locked = ["colors.ground"])))).toBeNull();
    });

    it("stays quiet at 6 days 23 hours and fires again at 7 days", () => {
      const at = (ms: number) => new Date(now.getTime() - ms).toISOString();
      const quiet = [{ pattern: "night-dimming" as const, at: at(6 * DAY_MS + 23 * 3_600_000) }];
      expect(run(threeNights(), open(), { past: quiet })).toBeNull();
      const over = [{ pattern: "night-dimming" as const, at: at(7 * DAY_MS) }];
      expect(run(threeNights(), open(), { past: over })?.pattern).toBe("night-dimming");
    });

    it("fires with an injected distinctNights of 2 where the default stays quiet", () => {
      const twoNights = threeNights().slice(0, 2);
      const config: VisualEvolutionConfig = {
        ...VISUAL_EVOLUTION_CONFIG,
        nightDimming: { ...VISUAL_EVOLUTION_CONFIG.nightDimming, distinctNights: 2 },
      };
      expect(run(twoNights)).toBeNull();
      expect(run(twoNights, open(), { config })?.pattern).toBe("night-dimming");
    });
  });

  describe("text-enlarging (Requirements 12.3, 12.6, 12.7, 12.8)", () => {
    const three = () => [enlarging(local(26, 10)), enlarging(local(27, 10)), enlarging(local(28, 10))];

    it("fires at 3 signals but not 2", () => {
      expect(run(three())?.pattern).toBe("text-enlarging");
      expect(run(three().slice(0, 2))).toBeNull();
    });

    it("raises type.scale by 0.125", () => {
      const proposal = run(three());
      expect(proposal?.name).toBe("Larger text");
      expect(proposal?.counts).toEqual({ signals: 3 });
      expect(proposal?.changes).toEqual([{ path: "type.scale", value: 1.125 }]);
    });

    it("caps type.scale at 1.5", () => {
      const proposal = run(three(), open((g) => void (g.type.scale = 1.45)));
      expect(proposal?.changes).toEqual([{ path: "type.scale", value: 1.5 }]);
    });

    it("is suppressed by a type lock (Arcilla viva locks type)", () => {
      expect(run(three(), structuredClone(DEFAULT_VISUAL_GENOME) as VisualGenome)).toBeNull();
    });

    it("stays quiet during the quiet period", () => {
      const past = [{ pattern: "text-enlarging" as const, at: new Date(now.getTime() - 2 * DAY_MS).toISOString() }];
      expect(run(three(), open(), { past })).toBeNull();
    });
  });

  describe("signal provenance (Requirement 10.9)", () => {
    it("night-dimming lists exactly the signals that counted", () => {
      const counted = threeNights();
      const daytime = dimming(local(27, 14));
      const tooOld = dimming(local(10, 22));
      const notDimming = enlarging(local(28, 22));
      const proposal = run([...counted, daytime, tooOld, notDimming]);
      expect(proposal?.pattern).toBe("night-dimming");
      expect([...(proposal?.signalIds ?? [])].sort()).toEqual(counted.map((s) => s.id).sort());
    });

    it("text-enlarging lists the enlarging signals", () => {
      const counted = [enlarging(local(26, 10)), enlarging(local(27, 10)), enlarging(local(28, 10))];
      const proposal = run([...counted, dimming(local(27, 14))]);
      expect(proposal?.pattern).toBe("text-enlarging");
      expect([...(proposal?.signalIds ?? [])].sort()).toEqual(counted.map((s) => s.id).sort());
    });
  });

  describe("combination and purity (Requirements 12.7, 12.9, 13.5)", () => {
    const both = () => [
      ...[26, 27, 28].map((day) => ({ ...dimming(local(day, 22)), scaleDelta: 0.125 })),
    ];

    it("night-dimming wins when both patterns are found", () => {
      expect(run(both())?.pattern).toBe("night-dimming");
    });

    it("falls through to text-enlarging when the night genes are locked", () => {
      const proposal = run(both(), open((g) => void (g.locked = ["colors.surface"])));
      expect(proposal?.pattern).toBe("text-enlarging");
    });

    it("returns deep-equal but distinct objects for the same input", () => {
      const signals = threeNights();
      const current = open();
      const first = run(signals, current);
      const second = run(signals, current);
      expect(first).toEqual(second);
      expect(first).not.toBe(second);
      expect(first?.changes).not.toBe(second?.changes);
    });
  });
});
