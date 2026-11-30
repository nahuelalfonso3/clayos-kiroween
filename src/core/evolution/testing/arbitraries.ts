import fc from "fast-check";
import type { AppGenome, Block } from "../../genome/schema";
import { KIT_TYPES } from "../../genome/kit-types";
import { arbAppGenome, arbBlock, arbKitBlock, arbProps } from "../../genome/testing/arbitraries";
import { lockablePaths } from "../paths";
import type { MutationProposal } from "../proposal";
import type { ScriptItem } from "../loop";
import type { EvolutionInput, KitInputType, TaskRecord } from "../types";

/** Test support for the Evolution_Engine. Nothing outside `*.test.ts` files imports it. */

const arbSentence = fc.stringMatching(/^[A-Za-z][A-Za-z0-9 ]{0,60}[A-Za-z0-9]$/);
const arbNick = fc.stringMatching(/^[A-Za-z][A-Za-z0-9 ]{0,12}[A-Za-z0-9]$/);

function collectionsOf(genome: AppGenome): string[] {
  const names = new Set<string>();
  for (const b of genome.blocks) {
    if (b.reads !== undefined) names.add(b.reads);
    if (b.writes !== undefined) names.add(b.writes);
  }
  return [...names];
}

/** A block whose id and bindings are often drawn from the genome, otherwise arbitrary. */
function arbBlockFor(genome: AppGenome, kitOnly: boolean): fc.Arbitrary<Block> {
  const ids = genome.blocks.map((b) => b.id);
  const pool = collectionsOf(genome);
  const arbId = fc.oneof(
    fc.constantFrom(...ids),
    fc.string(),
    fc.constantFrom("fresh-a", "fresh-b", "fresh-c"),
  );
  const arbPick: fc.Arbitrary<string | null | undefined> =
    pool.length > 0
      ? fc.oneof(fc.constant(undefined), fc.constant(null), fc.constantFrom(...pool))
      : fc.constant(undefined);
  return fc
    .tuple(kitOnly ? arbKitBlock : arbBlock, arbId, arbPick, arbPick)
    .map(([block, id, reads, writes]) => {
      const next: Record<string, unknown> = { ...block, id };
      if (reads === null) delete next.reads;
      else if (reads !== undefined) next.reads = reads;
      if (writes === null) delete next.writes;
      else if (writes !== undefined) next.writes = writes;
      return next as Block;
    });
}

/** A proposal that names real blocks and in-range positions, so many are accepted. */
function arbRealProposal(genome: AppGenome): fc.Arbitrary<MutationProposal["operator"]> {
  const n = genome.blocks.length;
  const arbExisting = fc.constantFrom(...genome.blocks);
  const arbKey = fc.oneof(fc.constantFrom("title", "days", "groupBy", "fields"), fc.string({ maxLength: 4 }));
  const arbJson = fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null));
  const ops: fc.Arbitrary<MutationProposal["operator"]>[] = [
    fc.record({ op: fc.constant("addBlock" as const), at: fc.integer({ min: 0, max: n }), block: arbBlockFor(genome, true) }),
    arbExisting.map((b) => ({ op: "removeBlock" as const, blockId: b.id })),
    fc.tuple(arbExisting, fc.integer({ min: 0, max: n - 1 })).map(([b, to]) => ({ op: "moveBlock" as const, blockId: b.id, to })),
    fc.tuple(arbExisting, arbKey, fc.option(arbJson, { nil: undefined })).map(([b, key, value]) =>
      value === undefined
        ? { op: "changeProp" as const, blockId: b.id, key }
        : { op: "changeProp" as const, blockId: b.id, key, value },
    ),
    fc.tuple(arbExisting, fc.constantFrom(...KIT_TYPES), arbProps).map(([b, type, props]) => ({
      op: "swapType" as const,
      blockId: b.id,
      type,
      props,
    })),
  ];
  if (n >= 2) {
    ops.push(
      fc.tuple(fc.shuffledSubarray(genome.blocks, { minLength: 2, maxLength: 2 }), arbBlockFor(genome, true)).map(([[a, b], block]) => ({
        op: "mergeBlocks" as const,
        blockIds: [(a as Block).id, (b as Block).id] as [string, string],
        block: {
          ...block,
          ...((a as Block).reads ?? (b as Block).reads ? { reads: (a as Block).reads ?? (b as Block).reads } : {}),
          ...((a as Block).writes ?? (b as Block).writes ? { writes: (a as Block).writes ?? (b as Block).writes } : {}),
        } as Block,
      })),
    );
  }
  ops.push(
    fc.tuple(arbExisting, arbBlockFor(genome, true), arbBlockFor(genome, true)).map(([b, x, y]) => ({
      op: "splitBlock" as const,
      blockId: b.id,
      blocks: [x, y] as [Block, Block],
    })),
  );
  return fc.oneof(...ops);
}

/** Any operator with arbitrary ids, positions (including out of range) and blocks (including `custom`). */
function arbWildProposal(genome: AppGenome): fc.Arbitrary<MutationProposal["operator"]> {
  const arbId = fc.oneof(fc.constantFrom(...genome.blocks.map((b) => b.id)), fc.string());
  const arbPos = fc.integer({ min: -3, max: 16 });
  return fc.oneof(
    fc.record({ op: fc.constant("addBlock" as const), at: arbPos, block: arbBlockFor(genome, false) }),
    fc.record({ op: fc.constant("removeBlock" as const), blockId: arbId }),
    fc.record({ op: fc.constant("moveBlock" as const), blockId: arbId, to: arbPos }),
    fc.record({ op: fc.constant("changeProp" as const), blockId: arbId, key: fc.string({ maxLength: 4 }), value: fc.jsonValue({ maxDepth: 1 }) }),
    fc.record({ op: fc.constant("swapType" as const), blockId: arbId, type: fc.oneof(fc.constantFrom(...KIT_TYPES), fc.constant("custom"), fc.string()), props: arbProps }),
    fc.record({ op: fc.constant("mergeBlocks" as const), blockIds: fc.tuple(arbId, arbId), block: arbBlockFor(genome, false) }),
    fc.record({ op: fc.constant("splitBlock" as const), blockId: arbId, blocks: fc.tuple(arbBlockFor(genome, false), arbBlockFor(genome, false)) }),
  ) as fc.Arbitrary<MutationProposal["operator"]>;
}

/**
 * A proposal for `genome`: half the time real block ids and in-range positions,
 * otherwise arbitrary, including `custom` blocks, duplicate ids and out-of-range counts.
 */
export function arbProposal(genome: AppGenome): fc.Arbitrary<MutationProposal> {
  return fc
    .tuple(fc.oneof(arbRealProposal(genome), arbWildProposal(genome)), arbSentence, arbNick)
    .map(([operator, hypothesis, nickname]) => ({ operator, hypothesis, nickname }));
}

/** An app genome with distinct simple block ids and a `locked` list of real paths, absent paths and arbitrary strings. */
export const arbLockedGenome: fc.Arbitrary<AppGenome> = arbAppGenome.chain((genome) => {
  const renamed: AppGenome = {
    ...genome,
    blocks: genome.blocks.map((b, i) => ({ ...b, id: `b${i}` }) as Block),
  };
  const real = lockablePaths(renamed);
  const arbPath = fc.oneof(
    { weight: 4, arbitrary: real.length > 0 ? fc.constantFrom(...real) : fc.constant("blocks.b0") },
    { weight: 1, arbitrary: fc.constantFrom("blocks.ghost", "blocks.b0.props.absent", "hypothesis") },
    { weight: 1, arbitrary: fc.string() },
  );
  return fc.array(arbPath, { maxLength: 4 }).map((locked) => ({ ...renamed, locked }));
});

const arbTaskRecordFor = (genomeId: string, trialId: string): fc.Arbitrary<TaskRecord> =>
  fc.record({
    id: fc.stringMatching(/^t[a-z0-9]{1,6}$/),
    genomeId: fc.constant(genomeId),
    species: fc.constant("demo"),
    startedAt: fc.constant("2026-11-24T09:00:00.000Z"),
    durationMs: fc.integer({ min: 1000, max: 60_000 }),
    steps: fc.integer({ min: 0, max: 12 }),
    outcome: fc.constantFrom("finished" as const, "abandoned" as const),
    undos: fc.integer({ min: 0, max: 2 }),
    reopened: fc.boolean(),
    searched: fc.boolean(),
    trialId: fc.constant(trialId),
  });

/**
 * Two sets of Task_Records tagged with one Trial, for `demo-v1` (Incumbent) and `demo-v2`
 * (Candidate). Either set may be empty, and sometimes the Candidate's set repeats the
 * Incumbent's measurements so the scores tie.
 */
export function arbTaskRecordPair(
  trialId = "trial-1",
): fc.Arbitrary<{ incumbent: TaskRecord[]; candidate: TaskRecord[] }> {
  const arbSet = (genomeId: string) => fc.array(arbTaskRecordFor(genomeId, trialId), { maxLength: 8 });
  const independent = fc.record({ incumbent: arbSet("demo-v1"), candidate: arbSet("demo-v2") });
  const tied = arbSet("demo-v1").map((incumbent) => ({
    incumbent,
    candidate: incumbent.map((r) => ({ ...r, genomeId: "demo-v2" })),
  }));
  return fc.oneof({ weight: 3, arbitrary: independent }, { weight: 1, arbitrary: tied });
}

const SPECIES = ["s0", "s1", "s2"] as const;
const SCRIPT_START = Date.UTC(2026, 10, 24, 9, 0, 0);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

type ScriptStep =
  | { k: "birth"; species: number; genome: AppGenome }
  | { k: "unbirth"; species: number; version: number }
  | { k: "task"; species: number; version: number; steps: number; end: "taskFinished" | "abandoned"; undo: boolean; gapMin: number }
  | { k: "mutate"; species: number }
  | { k: "stop"; species: number }
  | { k: "tick"; days: number }
  | { k: "revive"; species: number; version: number }
  | { k: "revert"; species: number }
  | { k: "undoSelection"; species: number }
  | { k: "restore" };

const arbSpecies = fc.integer({ min: 0, max: SPECIES.length - 1 });
const arbVersion = fc.integer({ min: 1, max: 4 });

const arbScriptStep: fc.Arbitrary<ScriptStep> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc
      .tuple(arbSpecies, arbLockedGenome)
      .map(([species, genome]): ScriptStep => ({ k: "birth", species, genome })),
  },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("unbirth" as const), species: arbSpecies, version: arbVersion }) },
  {
    weight: 14,
    arbitrary: fc.record({
      k: fc.constant("task" as const),
      species: arbSpecies,
      version: arbVersion,
      steps: fc.integer({ min: 0, max: 4 }),
      end: fc.constantFrom("taskFinished" as const, "abandoned" as const),
      undo: fc.boolean(),
      gapMin: fc.integer({ min: 1, max: 30 }),
    }),
  },
  { weight: 3, arbitrary: fc.record({ k: fc.constant("mutate" as const), species: arbSpecies }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("stop" as const), species: arbSpecies }) },
  { weight: 2, arbitrary: fc.record({ k: fc.constant("tick" as const), days: fc.integer({ min: 0, max: 20 }) }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("revive" as const), species: arbSpecies, version: arbVersion }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("revert" as const), species: arbSpecies }) },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("undoSelection" as const), species: arbSpecies }) },
  { weight: 1, arbitrary: fc.constant({ k: "restore" as const }) },
);

/**
 * A run of the engine: `inputs` for `runScript` and `instants` for `scriptedClock`.
 * It covers births, birth Undos, Task events, live mutations, Selections (a Trial
 * ends after enough Tasks), Selection Undos, stops, ticks, Revivals, Reverts and
 * restores. Input instants never go backwards, and `instants` is non-decreasing.
 * Ids are guesses (`s0-v1` to `s2-v4`), so some inputs name something that does not
 * exist; the engine must tolerate them. Pair it with a `FakeMutationSource`.
 */
export const arbEngineScript: fc.Arbitrary<{ inputs: ScriptItem[]; instants: Date[] }> = fc
  .array(arbScriptStep, { minLength: 1, maxLength: 60 })
  .map((steps) => {
    let time = SCRIPT_START;
    const instants: Date[] = [new Date(time)];
    const inputs: ScriptItem[] = [];
    const at = (advanceMs: number): Date => {
      time += advanceMs;
      const date = new Date(time);
      instants.push(date);
      return date;
    };
    const idOf = (species: number, version: number) => `${SPECIES[species]}-v${version}`;
    for (const step of steps) {
      switch (step.k) {
        case "birth": {
          const species = SPECIES[step.species];
          const genome: AppGenome = { ...step.genome, id: `${species}-v1`, species, gen: 1, parents: [] };
          inputs.push({ kind: "addNewborn", genome, nickname: `Nick ${species}`, at: at(MINUTE) });
          break;
        }
        case "unbirth":
          inputs.push({ kind: "removeNewborn", genomeId: idOf(step.species, step.version) });
          break;
        case "task": {
          const genomeId = idOf(step.species, step.version);
          const kit = (type: KitInputType, advance: number): EvolutionInput => ({ kind: "kit", type, genomeId, at: at(advance) });
          inputs.push(kit("taskStarted", step.gapMin * MINUTE));
          for (let i = 0; i < step.steps; i++) inputs.push(kit("step", 5_000));
          if (step.undo) inputs.push(kit("undo", 5_000));
          inputs.push(kit(step.end, 10_000));
          break;
        }
        case "mutate":
          inputs.push({ kind: "requestMutation", species: SPECIES[step.species], mode: "live" });
          break;
        case "stop":
          inputs.push({ kind: "stopTrial", species: SPECIES[step.species], at: at(MINUTE) });
          break;
        case "tick":
          inputs.push({ kind: "tick", at: at(step.days * DAY + MINUTE) });
          break;
        case "revive":
          inputs.push({ kind: "revive", genomeId: idOf(step.species, step.version), at: at(MINUTE) });
          break;
        case "revert":
          inputs.push({ kind: "revert", species: SPECIES[step.species], at: at(MINUTE) });
          break;
        case "undoSelection":
          inputs.push({ kind: "undoLatestSelection", species: SPECIES[step.species], at: at(MINUTE) });
          break;
        case "restore":
          inputs.push({ kind: "restoreLast" });
          break;
      }
    }
    return { inputs, instants };
  });
