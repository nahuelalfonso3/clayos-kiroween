/**
 * Notification list helper (Requirements 8.1, 8.4, 8.7, 8.8).
 *
 * Pure and immutable: every function returns a new list. The list is stored
 * newest first; `visible` caps what is shown at three.
 */

export const MAX_VISIBLE = 3;

export interface ShellNotification {
  readonly id: string;
  readonly title: string;
  /** One sentence saying why this happened. */
  readonly reason: string;
  /** Shown behind the "Why this?" button when present. */
  readonly explanation?: string;
  /** Shown as an Undo button when present. */
  readonly undo?: () => void;
}

/** Adds a notification at the front (newest first). */
export function add(
  list: readonly ShellNotification[],
  notification: ShellNotification,
): ShellNotification[] {
  return [notification, ...list];
}

/** Removes the notification with this id. An unknown id leaves the list unchanged. */
export function dismiss(
  list: readonly ShellNotification[],
  id: string,
): ShellNotification[] {
  return list.filter((n) => n.id !== id);
}

/** The notifications to show: the three newest. */
export function visible(
  list: readonly ShellNotification[],
): ShellNotification[] {
  return list.slice(0, MAX_VISIBLE);
}

/**
 * Runs the notification's undo action, then removes it. A notification with no
 * undo action, or an unknown id, leaves the list unchanged.
 */
export function undo(
  list: readonly ShellNotification[],
  id: string,
): ShellNotification[] {
  const target = list.find((n) => n.id === id);
  if (!target || !target.undo) return [...list];
  target.undo();
  return dismiss(list, id);
}
