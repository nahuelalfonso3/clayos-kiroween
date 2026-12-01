import type { EnvironmentConfig } from "./config";

export const ENVIRONMENT_IDS = ["everyday", "morning", "study", "night"] as const;
export type EnvironmentId = (typeof ENVIRONMENT_IDS)[number];
export type SwitchCause =
  | "pin"
  | "unpin"
  | "calendar"
  | "block-ended"
  | "clock-night"
  | "clock-morning"
  | "clock-day";

/** ISO instants, start < end. Holds no text from the calendar. */
export interface StudyBlock {
  start: string;
  end: string;
}

export interface Hold {
  kept: EnvironmentId;
  undone: EnvironmentId;
}

export interface EnvironmentInput {
  at: Date;
  timeZone: string;
  blocks: readonly StudyBlock[];
  pin: EnvironmentId | null;
  hold: Hold | null;
  previous: EnvironmentId;
  config?: EnvironmentConfig;
}

export interface SwitchValues {
  /** The instant of the decision; quoted as a time by clock causes. */
  at: string;
  /** calendar: end of the latest-ending Study_Block that holds `at`. */
  until?: string;
  /** pin: the pinned Environment. */
  pinned?: EnvironmentId;
  /** unpin: the Environment that was pinned. */
  unpinned?: EnvironmentId;
}

export interface EnvironmentDecision {
  environment: EnvironmentId;
  cause: SwitchCause;
  values: SwitchValues;
}

export interface LookChoice {
  generationId: string;
  setAt: string;
  by: "look-change" | "edit";
}

export interface AppRule {
  environment: "morning" | "study" | "night" | "none";
  setAt: string;
}

export interface EnvironmentState {
  current: EnvironmentId;
  since: string;
  pin: EnvironmentId | null;
  hold: Hold | null;
  /** null: visual-arcilla-viva, nothing learned. */
  homeLook: LookChoice | null;
  lookHabits: Partial<Record<"study" | "night", LookChoice>>;
  /** By species. */
  appRules: Readonly<Record<string, AppRule>>;
}

export interface EnvironmentSwitch {
  id: string;
  from: EnvironmentId;
  to: EnvironmentId;
  cause: SwitchCause;
  values: SwitchValues;
  /** What undoSwitch puts back besides `from`. */
  undo: { since: string; pin: EnvironmentId | null };
}
