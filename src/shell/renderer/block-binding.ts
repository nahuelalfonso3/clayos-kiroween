import type { Block } from "../../core/genome";
import type { Unsubscribe } from "../../core/store/types";
import type { KitRecord, PieceState, WriteRequest } from "../../kit/types";

/** The operation a block last failed at, so a Retry_Request repeats exactly that (Requirement 20.7). */
export type FailedOperation =
  | { readonly kind: "read" }
  | { readonly kind: "write"; readonly request: WriteRequest };

/** What the renderer holds for one block. */
export interface BlockBinding {
  readonly records: readonly KitRecord[];
  readonly state: PieceState;
  /** The store subscription made for this block, or null when it reads nothing or is not subscribed. */
  readonly subscription: Unsubscribe | null;
  readonly lastFailed: FailedOperation | null;
}

/** A block that reads starts in `loading` until its first read settles (Requirement 20.2). */
export function initialBinding(block: Block): BlockBinding {
  return {
    records: [],
    state: block.reads === undefined ? "ready" : "loading",
    subscription: null,
    lastFailed: null,
  };
}

export function withSubscription(binding: BlockBinding, subscription: Unsubscribe | null): BlockBinding {
  return { ...binding, subscription };
}

/** A read settled: new records, and the block leaves `loading` or `error` (Requirements 20.2, 20.3). */
export function readSettled(binding: BlockBinding, records: readonly KitRecord[]): BlockBinding {
  if (binding.state === "ended") return { ...binding, records };
  return { ...binding, records, state: "ready", lastFailed: null };
}

/** A rejected read puts only this block in `error` (Requirement 20.6). */
export function readRejected(binding: BlockBinding): BlockBinding {
  if (binding.state === "ended") return binding;
  return { ...binding, state: "error", lastFailed: { kind: "read" } };
}

/** A rejected write puts only this block in `error` and remembers the write (Requirements 20.6, 20.7). */
export function writeRejected(binding: BlockBinding, request: WriteRequest): BlockBinding {
  if (binding.state === "ended") return binding;
  return { ...binding, state: "error", lastFailed: { kind: "write", request } };
}

/**
 * A Retry_Request: the operation to repeat, and the binding to show meanwhile.
 * A read retry goes back to `loading`; a write retry keeps the piece as it is
 * until the write settles. With nothing failed there is nothing to repeat.
 */
export function retryRequested(binding: BlockBinding): {
  readonly binding: BlockBinding;
  readonly operation: FailedOperation | null;
} {
  const operation = binding.lastFailed;
  if (operation === null) return { binding, operation: null };
  const state: PieceState = operation.kind === "read" ? "loading" : "ready";
  return { binding: { ...binding, state, lastFailed: null }, operation };
}

/** The End_Condition was met: every block is drawn `ended` (Requirement 20.8). */
export function ended(binding: BlockBinding): BlockBinding {
  return { ...binding, state: "ended" };
}

/** Whether a reported condition is the one the genome names; any other never ends the app (Requirement 20.9). */
export function endMatches(when: string | undefined, reported: string): boolean {
  return when !== undefined && when === reported;
}
