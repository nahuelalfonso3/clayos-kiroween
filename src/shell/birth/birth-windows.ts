import type { AppGenome } from "../../core/genome";
import type { NotYetAnswer } from "../../pages/api/_birth/birth-answer";

/**
 * Birth_Window state (Requirements 19.2, 19.3, 11.3, 11.6): a pure, total reducer.
 * No DOM, timers or store; the handler owns those and feeds actions in.
 */
export type BirthWindowState =
  | { readonly phase: "forming" }
  | {
      readonly phase: "born";
      readonly genome: AppGenome;
      /** Blocks shown so far, from 0 to the genome's block count. */
      readonly revealed: number;
    }
  | {
      readonly phase: "not-yet";
      readonly answer: NotYetAnswer;
      /** Id of the saved Unborn_Species record, or null when nothing is saved. */
      readonly savedId: string | null;
    }
  | { readonly phase: "closed" };

export type BirthWindowAction =
  | { readonly type: "born"; readonly genome: AppGenome }
  | { readonly type: "reveal" }
  | { readonly type: "not-yet"; readonly answer: NotYetAnswer }
  | { readonly type: "saved"; readonly id: string }
  | { readonly type: "unsaved" }
  | { readonly type: "close" };

export const FORMING: BirthWindowState = { phase: "forming" };

export function birthWindowReducer(state: BirthWindowState, action: BirthWindowAction): BirthWindowState {
  if (state.phase === "closed") return state;
  switch (action.type) {
    case "born":
      return state.phase === "forming" ? { phase: "born", genome: action.genome, revealed: 0 } : state;
    case "reveal":
      return state.phase === "born" && state.revealed < state.genome.blocks.length
        ? { ...state, revealed: state.revealed + 1 }
        : state;
    case "not-yet":
      return state.phase === "forming" ? { phase: "not-yet", answer: action.answer, savedId: null } : state;
    case "saved":
      return state.phase === "not-yet" ? { ...state, savedId: action.id } : state;
    case "unsaved":
      return state.phase === "not-yet" ? { ...state, savedId: null } : state;
    case "close":
      return { phase: "closed" };
    default:
      return state;
  }
}

/** True once every block of a born genome is shown. */
export function isFullyRevealed(state: BirthWindowState): boolean {
  return state.phase === "born" && state.revealed >= state.genome.blocks.length;
}

/** The genome with only the blocks revealed so far; earlier blocks keep their ids, so they stay mounted. */
export function revealedGenome(genome: AppGenome, revealed: number): AppGenome {
  return { ...genome, blocks: genome.blocks.slice(0, Math.max(0, revealed)) };
}
