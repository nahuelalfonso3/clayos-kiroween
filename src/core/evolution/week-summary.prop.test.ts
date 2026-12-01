import fc from "fast-check";
import { describe, expect, it } from "vitest";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { SCRIPT_START_MS, SCRIPT_ZONES } from "../environments/testing/arbitraries";
import { ShareJsonSchema, shareJson, shareText, weekSummary } from "./week-summary";
import type { WeekSummaryInput } from "./week-summary";

// Feature: clayos-adapt, Property 4: Share my week holds no raw event, item title or typed text

const t = createTranslator(en as Record<string, string>);
const DAY_MS = 86_400_000;

/** `zq` plus 6 to 12 lowercase letters: cannot occur in catalog lines, numbers or dates. */
const arbMarker = fc
  .stringMatching(/^[a-z]{6,12}$/)
  .map((letters) => `zq${letters}`);

const arbInstant = fc
  .integer({ min: 0, max: 21 * DAY_MS })
  .map((offset) => new Date(SCRIPT_START_MS + offset).toISOString());

/** Text fields that the summary input type does not name but real records carry. */
function withText<T extends object>(base: T, texts: Record<string, string>): T {
  return { ...base, ...texts };
}

const arbInput = fc
  .record({
    specimens: fc.array(
      fc.record({ species: arbMarker, enteredAt: arbInstant, id: arbMarker, request: arbMarker, title: arbMarker }),
      { maxLength: 8 },
    ),
    tasks: fc.array(
      fc.record({
        species: arbMarker,
        startedAt: arbInstant,
        durationMs: fc.integer({ min: 0, max: 3_600_000 }),
        outcome: fc.constantFrom("finished" as const, "abandoned" as const),
        id: arbMarker,
        itemTitle: arbMarker,
        value: arbMarker,
      }),
      { maxLength: 12 },
    ),
    selections: fc.array(fc.record({ at: arbInstant, sentence: arbMarker }), { maxLength: 6 }),
    unborn: fc.array(fc.record({ savedAt: arbInstant, request: arbMarker }), { maxLength: 6 }),
    weeklyTimeRecoveredMs: fc.integer({ min: -60_000, max: 10 * 3_600_000 }),
    now: arbInstant.map((iso) => new Date(iso)),
    timeZone: fc.constantFrom(...SCRIPT_ZONES),
  })
  .map((r): { input: WeekSummaryInput; markers: string[] } => {
    const markers = [
      ...r.specimens.flatMap((s) => [s.species, s.id, s.request, s.title]),
      ...r.tasks.flatMap((x) => [x.species, x.id, x.itemTitle, x.value]),
      ...r.selections.map((s) => s.sentence),
      ...r.unborn.map((u) => u.request),
    ];
    const input: WeekSummaryInput = {
      specimens: r.specimens.map((s) =>
        withText({ species: s.species, enteredAt: s.enteredAt }, { id: s.id, request: s.request, title: s.title }),
      ),
      tasks: r.tasks.map((x) =>
        withText(
          { species: x.species, startedAt: x.startedAt, durationMs: x.durationMs, outcome: x.outcome },
          { id: x.id, itemTitle: x.itemTitle, value: x.value },
        ),
      ),
      selections: r.selections.map((s) => withText({ at: s.at }, { sentence: s.sentence })),
      unborn: r.unborn.map((u) => withText({ savedAt: u.savedAt }, { request: u.request })),
      weeklyTimeRecoveredMs: r.weeklyTimeRecoveredMs,
      now: r.now,
      timeZone: r.timeZone,
    };
    return { input, markers };
  });

describe("Property 4: Share my week holds no raw event, item title or typed text", () => {
  it("never contains a marker and the Share_JSON parses strictly", () => {
    // **Validates: Requirements 17.8**
    fc.assert(
      fc.property(arbInput, ({ input, markers }) => {
        const summary = weekSummary(input);
        const text = shareText(summary, t, "en");
        const json = shareJson(summary);
        for (const marker of markers) {
          expect(text).not.toContain(marker);
          expect(json).not.toContain(marker);
        }
        expect(ShareJsonSchema.safeParse(JSON.parse(json)).success).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});
