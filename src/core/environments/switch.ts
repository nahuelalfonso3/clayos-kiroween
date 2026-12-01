import { decideEnvironment } from "./decide";
import type { EnvironmentConfig } from "./config";
import type {
  EnvironmentId,
  EnvironmentState,
  EnvironmentSwitch,
  StudyBlock,
} from "./types";

export interface StepContext {
  at: Date;
  timeZone: string;
  blocks: readonly StudyBlock[];
  /** Drawn by the caller from its injected Random; the engine draws nothing. */
  switchId: string;
  config?: EnvironmentConfig;
}

export interface StepResult {
  state: EnvironmentState;
  switch: EnvironmentSwitch | null;
}

/** Requirements 4.2, 4.6: decide, and emit a switch only when the Environment changes. */
export function stepEnvironment(state: EnvironmentState, ctx: StepContext): StepResult {
  const { decision, hold } = decideEnvironment({
    at: ctx.at,
    timeZone: ctx.timeZone,
    blocks: ctx.blocks,
    pin: state.pin,
    hold: state.hold,
    previous: state.current,
    ...(ctx.config ? { config: ctx.config } : {}),
  });

  if (decision.environment === state.current) {
    return { state: { ...state, hold }, switch: null };
  }

  const at = ctx.at.toISOString();
  const next: EnvironmentState = {
    ...state,
    current: decision.environment,
    since: at,
    hold,
  };
  const sw: EnvironmentSwitch = {
    id: ctx.switchId,
    from: state.current,
    to: decision.environment,
    cause: decision.cause,
    values: { ...decision.values },
    undo: { since: state.since, pin: state.pin },
  };
  return { state: next, switch: sw };
}

/** Requirement 5.4: a Pin ends any Hold, then steps. */
export function pinEnvironment(
  state: EnvironmentState,
  env: EnvironmentId,
  ctx: StepContext,
): StepResult {
  const result = stepEnvironment({ ...state, pin: env, hold: null }, ctx);
  if (result.switch === null) return result;
  return {
    state: result.state,
    // Undo must put back the Pin the state held before pinning, not the new one.
    switch: { ...result.switch, undo: { since: state.since, pin: state.pin } },
  };
}

/** Requirement 5.5: clearing the Pin also clears the Hold; a change is an `unpin` switch. */
export function unpinEnvironment(state: EnvironmentState, ctx: StepContext): StepResult {
  const formerPin = state.pin;
  const result = stepEnvironment({ ...state, pin: null, hold: null }, ctx);
  if (result.switch === null) return result;
  const { pinned: _pinned, ...values } = result.switch.values;
  return {
    state: result.state,
    switch: {
      ...result.switch,
      // The switch must restore the Pin that the state held before unpinning.
      undo: { since: state.since, pin: formerPin },
      cause: "unpin",
      values: formerPin === null ? values : { ...values, unpinned: formerPin },
    },
  };
}

/** Requirement 4.5: only the switch that is still current can be undone. Undoing is not a switch. */
export function undoSwitch(state: EnvironmentState, sw: EnvironmentSwitch): EnvironmentState {
  if (state.current !== sw.to) return state;
  return {
    ...state,
    current: sw.from,
    since: sw.undo.since,
    pin: sw.undo.pin,
    hold: { kept: sw.from, undone: sw.to },
  };
}
