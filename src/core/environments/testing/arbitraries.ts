import fc from "fast-check";
import { createRandom } from "../../time/random";
import type { Translate } from "../../evolution/types";
import { switchReason } from "../reasons";
import { pinEnvironment, stepEnvironment, undoSwitch, unpinEnvironment } from "../switch";
import type { StepContext } from "../switch";
import { ENVIRONMENT_IDS } from "../types";
import type {
  EnvironmentId,
  EnvironmentState,
  EnvironmentSwitch,
  Hold,
  StudyBlock,
} from "../types";

/** Test support for the Environment_Engine. Nothing outside `*.test.ts` files imports it. */

export const SCRIPT_ZONES = [
  "UTC",
  "Europe/Madrid",
  "America/New_York",
  "Asia/Kolkata",
  "Pacific/Auckland",
] as const;

/** Every script starts here; ticks fall within 21 days after it. */
export const SCRIPT_START_MS = Date.UTC(2026, 10, 2, 0, 0, 0);
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

export const arbEnvironmentId: fc.Arbitrary<EnvironmentId> = fc.constantFrom(...ENVIRONMENT_IDS);

const arbInstant: fc.Arbitrary<string> = fc
  .integer({ min: 0, max: 21 * DAY_MS })
  .map((offset) => new Date(SCRIPT_START_MS + offset).toISOString());

const arbHold: fc.Arbitrary<Hold> = fc
  .tuple(arbEnvironmentId, arbEnvironmentId)
  .filter(([kept, undone]) => kept !== undone)
  .map(([kept, undone]) => ({ kept, undone }));

/** Any current Environment, Pin, Hold and `since`; no learned looks or app rules. */
export const arbEnvironmentState: fc.Arbitrary<EnvironmentState> = fc
  .record({
    current: arbEnvironmentId,
    since: arbInstant,
    pin: fc.option(arbEnvironmentId, { nil: null }),
    hold: fc.option(arbHold, { nil: null }),
  })
  // A Hold is only ever created by an Undo, so `hold.kept` is the current Environment (design.md, Hold 3.3).
  .map((s) => ({
    ...s,
    hold: s.hold === null ? null : { kept: s.current, undone: s.hold.undone === s.current ? s.hold.kept : s.hold.undone },
    homeLook: null,
    lookHabits: {},
    appRules: {},
  }));

/** A Study_Block with start before end, within the script's 21 days (and a little after). */
export const arbStudyBlock: fc.Arbitrary<StudyBlock> = fc
  .tuple(fc.integer({ min: 0, max: 21 * DAY_MS }), fc.integer({ min: MINUTE_MS, max: 6 * 60 * MINUTE_MS }))
  .map(([offset, length]) => ({
    start: new Date(SCRIPT_START_MS + offset).toISOString(),
    end: new Date(SCRIPT_START_MS + offset + length).toISOString(),
  }));

export type ScriptOp =
  | { kind: "tick"; at: string }
  | { kind: "setBlocks"; blocks: StudyBlock[] }
  | { kind: "pin"; env: EnvironmentId; at: string }
  | { kind: "unpin"; at: string }
  | { kind: "undo" };

export interface EnvironmentScript {
  start: EnvironmentState;
  timeZone: (typeof SCRIPT_ZONES)[number];
  seed: number;
  ops: ScriptOp[];
}

const arbOp: fc.Arbitrary<ScriptOp> = fc.oneof(
  { weight: 4, arbitrary: arbInstant.map((at): ScriptOp => ({ kind: "tick", at })) },
  {
    weight: 2,
    arbitrary: fc
      .array(arbStudyBlock, { minLength: 0, maxLength: 6 })
      .map((blocks): ScriptOp => ({ kind: "setBlocks", blocks })),
  },
  {
    weight: 2,
    arbitrary: fc
      .tuple(arbEnvironmentId, arbInstant)
      .map(([env, at]): ScriptOp => ({ kind: "pin", env, at })),
  },
  { weight: 1, arbitrary: arbInstant.map((at): ScriptOp => ({ kind: "unpin", at })) },
  { weight: 1, arbitrary: fc.constant<ScriptOp>({ kind: "undo" }) },
);

export const arbEnvironmentScript: fc.Arbitrary<EnvironmentScript> = fc.record({
  start: arbEnvironmentState,
  timeZone: fc.constantFrom(...SCRIPT_ZONES),
  seed: fc.integer({ min: 0, max: 0xffffffff }),
  ops: fc.array(arbOp, { minLength: 0, maxLength: 40 }),
});

export interface ScriptSwitch {
  switch: EnvironmentSwitch;
  /** The state right after the switch. */
  state: EnvironmentState;
  /** `switchReason` of the switch in the script's zone. */
  reason: string;
}

/**
 * Drive the engine through the script. Switch ids come from `createRandom(seed)`.
 * Ticks, pins and unpins move time forward only: an instant earlier than the last one is lifted to it.
 * An undo applies to the latest switch and is skipped when there is none.
 */
export function runScript(script: EnvironmentScript, t: Translate): ScriptSwitch[] {
  const random = createRandom(script.seed);
  const out: ScriptSwitch[] = [];
  let state = script.start;
  let blocks: StudyBlock[] = [];
  let latest: EnvironmentSwitch | null = null;
  let clock = SCRIPT_START_MS;

  const contextAt = (iso: string): StepContext => {
    clock = Math.max(clock, Date.parse(iso));
    return {
      at: new Date(clock),
      timeZone: script.timeZone,
      blocks,
      switchId: `switch-${random.nextU32().toString(16)}`,
    };
  };

  const record = (result: { state: EnvironmentState; switch: EnvironmentSwitch | null }): void => {
    state = result.state;
    if (result.switch === null) return;
    latest = result.switch;
    out.push({
      switch: result.switch,
      state: result.state,
      reason: switchReason(result.switch, t, script.timeZone),
    });
  };

  for (const op of script.ops) {
    switch (op.kind) {
      case "tick":
        record(stepEnvironment(state, contextAt(op.at)));
        break;
      case "setBlocks":
        blocks = op.blocks;
        break;
      case "pin":
        record(pinEnvironment(state, op.env, contextAt(op.at)));
        break;
      case "unpin":
        record(unpinEnvironment(state, contextAt(op.at)));
        break;
      case "undo":
        if (latest !== null) state = undoSwitch(state, latest);
        break;
    }
  }
  return out;
}
