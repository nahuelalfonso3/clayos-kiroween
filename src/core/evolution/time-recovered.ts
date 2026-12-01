import { isForgotten, type EvolutionState, type Selection } from "./types";

/**
 * Time_Recovered: an estimate, in milliseconds, of the time evolution gave back.
 *
 * Only Selections the Candidate wins count (the Fossil is the replaced Incumbent),
 * and Selections decided in `free` mode add nothing. For each one the term is
 * `max(0, Incumbent median − Candidate median) × 1000 × count`, where `count` is
 * the number of finished Tasks of the survivor that started at or after the
 * Selection (and at or after `since`) and before the end of its credit interval.
 * The interval ends at the next Selection of the species with a different
 * survivor, or at the survivor's `diedAt`. Same-survivor Selections never cut it.
 * Tasks inside Trial windows are deliberately not counted. A Forgotten_Selection
 * adds nothing (its numbers are gone) but still ends an earlier credit interval.
 */
export function timeRecovered(state: EvolutionState, opts: { since?: Date } = {}): number {
  const since = opts.since ? opts.since.getTime() : Number.NEGATIVE_INFINITY;
  let total = 0;

  state.selections.forEach((s, index) => {
    if (isForgotten(s) || s.survivorId !== s.candidateId || s.fitnessMode === "free") return;
    const perTaskMs = Math.max(0, s.incumbentSummary.medianSeconds - s.candidateSummary.medianSeconds) * 1000;
    if (perTaskMs === 0) return;

    const from = Math.max(Date.parse(s.at), since);
    const end = creditEnd(state, s, index);
    let count = 0;
    for (const task of state.tasks) {
      if (task.genomeId !== s.survivorId || task.outcome !== "finished") continue;
      const startedAt = Date.parse(task.startedAt);
      if (startedAt < from || startedAt >= end) continue;
      if (coveredEarlier(state, s, index, startedAt, since)) continue;
      count += 1;
    }
    total += perTaskMs * count;
  });

  return total;
}

/**
 * True when an earlier Selection with the same survivor already credits a Task that
 * started at `startedAt`, so each survivor Task counts once (from the first Selection).
 */
function coveredEarlier(state: EvolutionState, s: Selection, index: number, startedAt: number, since: number): boolean {
  for (let i = 0; i < index; i += 1) {
    const prev = state.selections[i]!;
    if (isForgotten(prev)) continue;
    if (prev.survivorId !== s.survivorId || prev.survivorId !== prev.candidateId || prev.fitnessMode === "free") continue;
    if (Math.max(0, prev.incumbentSummary.medianSeconds - prev.candidateSummary.medianSeconds) === 0) continue;
    if (startedAt >= Math.max(Date.parse(prev.at), since) && startedAt < creditEnd(state, prev, i)) return true;
  }
  return false;
}

/** The instant (ms) the survivor's credit interval ends; Infinity when nothing ends it. */
function creditEnd(state: EvolutionState, s: Selection, index: number): number {
  let end = Number.POSITIVE_INFINITY;
  // Record order breaks ties between Selections with the same instant.
  for (let i = index + 1; i < state.selections.length; i += 1) {
    const next = state.selections[i]!;
    if (next.species === s.species && next.survivorId !== s.survivorId) {
      end = Date.parse(next.at);
      break;
    }
  }
  const diedAt = state.specimens.find((sp) => sp.id === s.survivorId)?.diedAt;
  if (diedAt !== undefined) end = Math.min(end, Date.parse(diedAt));
  return end;
}
