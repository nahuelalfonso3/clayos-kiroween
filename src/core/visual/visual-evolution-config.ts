/**
 * The only file that holds the Look_Detector's thresholds, windows and quiet
 * period (Requirement 12.9).
 */
export const VISUAL_EVOLUTION_CONFIG = {
  /** Local hours `[startHour, 24)` and `[0, endHour)` count as night. */
  nightWindow: { startHour: 21, endHour: 5 },
  /** Dimming signals on this many distinct nights within this many days. */
  nightDimming: { distinctNights: 3, withinDays: 7, dimFactors: [0.8, 0.85, 0.9, 0.94] },
  /** Scale-raising signals within this many days, and the size of one step. */
  textEnlarging: { signals: 3, withinDays: 7, step: 0.125 },
  /** A pattern proposed within this many days stays quiet. */
  quietDays: 7,
} as const;

export type VisualEvolutionConfig = {
  readonly nightWindow: { readonly startHour: number; readonly endHour: number };
  readonly nightDimming: {
    readonly distinctNights: number;
    readonly withinDays: number;
    readonly dimFactors: readonly number[];
  };
  readonly textEnlarging: { readonly signals: number; readonly withinDays: number; readonly step: number };
  readonly quietDays: number;
};
