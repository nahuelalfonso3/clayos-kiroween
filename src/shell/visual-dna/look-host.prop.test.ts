// @vitest-environment jsdom
import fc from "fast-check";
import gsap from "gsap";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { VisualClient } from "../../ai/visual-client";
import { createInMemoryStore } from "../../core/store";
import { fixedClock } from "../../core/time/clock";
import { createRandom } from "../../core/time/random";
import { DEFAULT_VISUAL_GENOME, type VisualGenome } from "../../core/visual";
import { arbPassingPairColors, arbVisualGenomeWithPairs } from "../../core/visual/testing/arbitraries";
import { createTranslator } from "../../i18n/translate";
import { runningThemeTween, applyTheme } from "../theme/theme-applier";
import { createLookHost } from "./look-host";

// Feature: clayos-visual-dna, Property 3: Applying a Visual_Genome and then Undo restores the CSS variables exactly
// **Validates: Requirements 14.6**

type Colors = VisualGenome["colors"];
type Kind = "restore" | "edit" | "ask";

const NON_PAIR = ["border", "life", "lifeSoft", "fossil", "field", "accentSoft"] as const;

const arbColors = arbVisualGenomeWithPairs(arbPassingPairColors).map((g) => g.colors);

function genomeWith(id: string, colors: Colors): VisualGenome {
  return { ...structuredClone(DEFAULT_VISUAL_GENOME), id, name: id, colors, locked: [], parents: [] };
}

function snapshot(root: HTMLElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < root.style.length; i++) {
    const name = root.style.item(i);
    if (name.startsWith("--clay-")) out[name] = root.style.getPropertyValue(name);
  }
  return out;
}

describe("LookHost apply then Undo (Property 3)", () => {
  beforeAll(() => {
    gsap.globalTimeline.pause();
  });
  afterAll(() => {
    gsap.globalTimeline.resume();
  });

  it("restores every --clay-* variable exactly after Undo, tween settled or interrupted", async () => {
    await fc.assert(
      fc.asyncProperty(
        arbColors,
        arbColors,
        fc.constantFrom<Kind>("restore", "edit", "ask"),
        fc.boolean(),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 0xffffffff }),
        async (colorsA, colorsB, kind, reducedMotion, interruptPct, interruptPct2, seed) => {
          const first = genomeWith("visual-one", colorsA);
          let second = genomeWith("visual-two", colorsB);
          if (kind === "edit") {
            // One non-pair color changes, so the contrast gate stays satisfied.
            const key = NON_PAIR[seed % NON_PAIR.length] as (typeof NON_PAIR)[number];
            const value = colorsA[key] === "#123456" ? "#654321" : "#123456";
            second = genomeWith("visual-two", { ...colorsA, [key]: value });
          }
          const changes = (Object.keys(colorsA) as (keyof Colors)[])
            .filter((k) => second.colors[k] !== first.colors[k])
            .map((k) => ({ path: `colors.${k}`, value: second.colors[k] }));
          fc.pre(kind === "edit" || changes.length > 0);

          const root = document.createElement("div");
          applyTheme(root, first, { reducedMotion });
          const before = snapshot(root);

          const client: VisualClient = {
            requestVisual: async () =>
              ({
                kind: "mutated",
                candidate: second,
                changes,
                name: "Second",
                reason: "A reason.",
                origin: "cache",
              }) as never,
          };
          const host = createLookHost({
            store: createInMemoryStore().store,
            profileId: "p",
            clock: fixedClock(new Date("2026-12-10T12:00:00.000Z")),
            random: createRandom(seed),
            t: createTranslator({}),
            root,
            reducedMotion: () => reducedMotion,
            timeZone: "UTC",
            shipped: [first, second],
            client,
            recorder: { recordLookSignal: vi.fn(), forgetLookSignal: vi.fn() },
            initial: {
              records: [
                { id: "shipped:visual-one", kind: "shipped", genomeId: "visual-one", status: "current", locked: [] },
              ],
              signals: [],
            },
            notify: () => {},
          });
          expect(host.getState().currentId).toBe("visual-one");

          if (kind === "restore") host.restore("visual-two");
          else if (kind === "edit") {
            const key = NON_PAIR.find((k) => second.colors[k] !== first.colors[k]) as (typeof NON_PAIR)[number];
            host.editGene({ path: `colors.${key}`, value: second.colors[key] } as never, key);
          } else {
            const outcome = await host.ask("something");
            expect(outcome.kind).toBe("born");
          }
          // Edited and asked looks get a fresh id from stampVisual; a restore keeps "visual-two".
          expect(host.getState().currentId).not.toBe("visual-one");

          runningThemeTween(root)?.progress(interruptPct / 100);
          const entry = host.getState().history.at(-1);
          expect(entry).toBeDefined();
          host.undo((entry as { id: string }).id);
          expect(host.getState().currentId).toBe("visual-one");

          runningThemeTween(root)?.progress(interruptPct2 / 100);
          runningThemeTween(root)?.progress(1);
          await host.settled();

          expect(snapshot(root)).toEqual(before);
        },
      ),
      { numRuns: 100 },
    );
  });
});
