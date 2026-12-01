import { ENVIRONMENT_CONFIG, type EnvironmentConfig } from "./config";
import type { EnvironmentId, EnvironmentState, LookChoice } from "./types";

export type LookSlot = "home" | "study" | "night";

/** The slot that holds the look of an Environment: Everyday and Morning share the Home_Look. */
function slotOf(env: EnvironmentId): LookSlot {
  return env === "study" || env === "night" ? env : "home";
}

/** The generation id the Environment wears (Requirement 7.1). */
export function lookFor(
  state: EnvironmentState,
  env: EnvironmentId,
  config: EnvironmentConfig = ENVIRONMENT_CONFIG,
): string {
  const slot = slotOf(env);
  if (slot === "home") return state.homeLook?.generationId ?? config.homeLookDefault;
  return state.lookHabits[slot]?.generationId ?? config.defaultLooks[slot];
}

/**
 * Remember a look the user chose in the Current_Environment (Requirements 7.10 to 7.12).
 * Returns the new state and what the slot held before, so a Look_Undo can put it back.
 */
export function learnLook(
  state: EnvironmentState,
  generationId: string,
  at: string,
  by: LookChoice["by"],
): { state: EnvironmentState; replaced: { slot: LookSlot; previous: LookChoice | null } } {
  const slot = slotOf(state.current);
  const choice: LookChoice = { generationId, setAt: at, by };
  if (slot === "home") {
    return {
      state: { ...state, homeLook: choice },
      replaced: { slot, previous: state.homeLook },
    };
  }
  return {
    state: { ...state, lookHabits: { ...state.lookHabits, [slot]: choice } },
    replaced: { slot, previous: state.lookHabits[slot] ?? null },
  };
}
