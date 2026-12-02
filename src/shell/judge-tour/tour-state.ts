// Pure Judge_Tour visibility rule. No storage, no React, no DOM.

export type TourAction =
  | "osOpened"
  | "profileSwitched"
  | "stepPressed"
  | "dismissed"
  | "reopened";

export interface TourRecord {
  dismissed: boolean;
}

export interface TourState {
  cardVisible: boolean;
  dismissed: boolean;
}

/** The card is visible iff the stored record is missing or not dismissed. */
export function initialTourState(record: TourRecord | null): TourState {
  const dismissed = record?.dismissed === true;
  return { cardVisible: !dismissed, dismissed };
}

/**
 * Next state from the stored record and an action.
 * - dismissed: hides the card and sets dismissed.
 * - dismissed record: osOpened, profileSwitched and stepPressed keep it hidden;
 *   only reopened shows it (dismissed stays true).
 * - non-dismissed record: every other action keeps the card visible.
 */
export function tourReducer(record: TourRecord, action: TourAction): TourState {
  if (action === "dismissed") return { cardVisible: false, dismissed: true };
  if (record.dismissed) {
    return { cardVisible: action === "reopened", dismissed: true };
  }
  return { cardVisible: true, dismissed: false };
}
