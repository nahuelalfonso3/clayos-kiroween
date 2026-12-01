import { useSyncExternalStore } from "react";
import type { VisualLineage } from "../../core/visual";
import type { LookHost } from "./look-host";

/** The LookHost's current lineage; re-renders on every change. */
export function useLookHost(host: LookHost): VisualLineage {
  return useSyncExternalStore(host.subscribe, host.getState, host.getState);
}
