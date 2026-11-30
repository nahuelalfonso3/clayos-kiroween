import { useCallback, useEffect, useRef } from "react";
import type { KitEvent } from "../types";

export interface TaskControls {
  /** First user interaction: emits `taskStarted` unless a task is already open. */
  readonly begin: () => void;
  /** Begins the task if needed, then emits one `step`. Call only for user input. */
  readonly step: () => void;
  /** Emits `taskFinished` and closes the task, so the next interaction starts a new one. */
  readonly finish: () => void;
}

/**
 * Tracks one piece's task: `taskStarted` on the first interaction or the first
 * one after a `taskFinished`; `abandoned` on unmount while a task is open.
 */
export function useTask(emit: (event: KitEvent) => void): TaskControls {
  const emitRef = useRef(emit);
  emitRef.current = emit;
  const open = useRef(false);

  useEffect(
    () => () => {
      if (open.current) {
        open.current = false;
        emitRef.current({ type: "abandoned" });
      }
    },
    [],
  );

  const begin = useCallback(() => {
    if (open.current) return;
    open.current = true;
    emitRef.current({ type: "taskStarted" });
  }, []);

  const step = useCallback(() => {
    begin();
    emitRef.current({ type: "step" });
  }, [begin]);

  const finish = useCallback(() => {
    if (!open.current) begin();
    open.current = false;
    emitRef.current({ type: "taskFinished" });
  }, [begin]);

  return { begin, step, finish };
}
