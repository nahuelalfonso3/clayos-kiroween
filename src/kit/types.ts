import type { ReactElement } from "react";
import type { Block } from "../core/genome";
import type { Clock } from "../core/time/clock";
import type { Random } from "../core/time/random";
import type { TranslateValues } from "../i18n/translate";

/**
 * Kit-local record shape, structurally compatible with the store's
 * StoreRecord. Declared here because kit pieces never import src/core/store/.
 */
export type KitRecord = { readonly id: string } & Record<string, unknown>;

export type PieceState = "ready" | "empty" | "loading" | "error" | "ended";

export type KitEventType =
  | "taskStarted"
  | "step"
  | "taskFinished"
  | "abandoned"
  | "undo"
  | "search";

export interface KitEvent {
  readonly type: KitEventType;
}

export type EndCondition = "allRead" | "timerDone";

/** A piece asks the renderer to change stored data; it never calls the store itself. */
export type WriteRequest =
  | { readonly op: "put"; readonly record: KitRecord }
  | { readonly op: "remove"; readonly id: string };

export type WriteOutcome = { readonly ok: true } | { readonly ok: false };

export interface KitPieceProps {
  /** The one block this piece renders. */
  readonly block: Block;
  /** Records of block.reads; empty when the block reads nothing. */
  readonly records: readonly KitRecord[];
  /** loading, error and ended are owned by the renderer; the piece downgrades ready to empty itself. */
  readonly state: PieceState;
  /** The genome's end.message, for the ended state. */
  readonly endMessage?: string;
  /** The only time source a piece reads. */
  readonly clock: Clock;
  /** Source of the Form piece's record ids. */
  readonly random: Random;
  readonly t: (key: string, values?: TranslateValues) => string;
  readonly emit: (event: KitEvent) => void;
  readonly write: (req: WriteRequest) => Promise<WriteOutcome>;
  /** Tells the renderer an End_Condition was met. */
  readonly reportEnd: (condition: EndCondition) => void;
  readonly retry: () => void;
  /** False while the piece's window is minimized; pieces that tick pause. Default true. */
  readonly visible?: boolean;
  /** BCP 47 locale for formatting. Default "en-GB". */
  readonly locale?: string;
}

export type KitPieceComponent = (props: KitPieceProps) => ReactElement;
