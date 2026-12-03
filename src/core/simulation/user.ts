import type { AppGenome, Block } from "../genome/schema";
import type { Random } from "../time/random";
import type { RegretDraw } from "./types";

/**
 * The Simulated_User's Task: how long it takes, how many steps, and whether the
 * user regrets it, computed from the blocks of the genome in use (Requirement 8.6).
 *
 * Pure: the only randomness is the injected seeded `Random`, and it is drawn a
 * fixed number of times per call so a seed replays exactly. Two genomes that
 * differ in block order or in a hidden block get different expected costs, so a
 * real mutation changes fitness and the engine, not the config, decides the winner.
 */

/** Base cost of using one block of each type. */
const BASE_COST: Readonly<Record<Block["type"], { durationMs: number; steps: number }>> = {
  form: { durationMs: 4000, steps: 3 },
  list: { durationMs: 2500, steps: 1 },
  cards: { durationMs: 2500, steps: 1 },
  table: { durationMs: 3000, steps: 1 },
  chart: { durationMs: 2000, steps: 0 },
  calendar: { durationMs: 3000, steps: 1 },
  timer: { durationMs: 3500, steps: 2 },
  text: { durationMs: 1200, steps: 0 },
  clock: { durationMs: 1000, steps: 0 },
  custom: { durationMs: 3000, steps: 1 },
};

/** Extra time per position a needed block sits below the first two. */
const LATE_DURATION_MS = 700;
/** Extra steps (scrolls) per such position. */
const LATE_STEPS = 1;
/** Steps spent hunting for a hidden block. */
const HIDDEN_EXTRA_STEPS = 3;
const HIDDEN_EXTRA_DURATION_MS = 2500;
const SEARCH_IF_HIDDEN = 0.6;
const REOPEN_PER_LATE_POSITION = 0.08;
const MAX_REOPEN = 0.5;
const UNDO_BASE = 0.04;
/** Relative spread of the duration: ±15%. */
const SPREAD = 0.15;

function isHidden(block: Block): boolean {
  return block.props["hidden"] === true;
}

/** Information the user came for: anything that shows data, plus text. */
function isNeeded(block: Block): boolean {
  return block.reads !== undefined || block.type === "text";
}

interface Shape {
  durationMs: number;
  steps: number;
  pSearch: number;
  pReopen: number;
  pUndo: number;
}

function expectedShape(genome: AppGenome): Shape {
  let durationMs = 0;
  let steps = 0;
  let late = 0;
  let hiddenNeeded = 0;

  genome.blocks.forEach((block, index) => {
    if (isHidden(block)) {
      if (isNeeded(block)) hiddenNeeded += 1;
      return; // a hidden block is not on screen, so it costs no reading time
    }
    const base = BASE_COST[block.type];
    durationMs += base.durationMs;
    steps += base.steps;
    if (isNeeded(block)) {
      const position = Math.max(0, index - 1);
      late += position;
      durationMs += position * LATE_DURATION_MS;
      steps += position * LATE_STEPS;
    }
  });

  // Collections the app writes but no visible block reads: what you logged is hidden.
  const shown = new Set(
    genome.blocks.filter((b) => !isHidden(b) && b.reads !== undefined).map((b) => b.reads),
  );
  const orphanWrites = genome.blocks.filter(
    (b) => b.writes !== undefined && !shown.has(b.writes),
  ).length;
  const hidden = hiddenNeeded + orphanWrites;

  durationMs += hidden * HIDDEN_EXTRA_DURATION_MS;
  steps += hidden * HIDDEN_EXTRA_STEPS;

  return {
    durationMs,
    steps,
    pSearch: hidden > 0 ? 1 - (1 - SEARCH_IF_HIDDEN) ** hidden : 0,
    pReopen: Math.min(MAX_REOPEN, late * REOPEN_PER_LATE_POSITION + (hidden > 0 ? 0.15 : 0)),
    pUndo: Math.min(0.5, UNDO_BASE + hidden * 0.1),
  };
}

export function taskShape(
  genome: AppGenome,
  random: Random,
): { durationMs: number; steps: number; regret: RegretDraw } {
  const shape = expectedShape(genome);
  // Fixed draw order and count: spread, step jitter, then one draw per regret signal.
  const spread = 1 + (random.nextFloat() * 2 - 1) * SPREAD;
  const jitter = random.nextInt(0, 1);
  const search = random.nextFloat() < shape.pSearch;
  const reopen = random.nextFloat() < shape.pReopen;
  const undo = random.nextFloat() < shape.pUndo;

  return {
    durationMs: Math.max(1, Math.round(shape.durationMs * spread)),
    steps: Math.max(1, shape.steps + jitter + (search ? 1 : 0)),
    regret: { undo, search, reopen },
  };
}
