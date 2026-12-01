import { useSyncExternalStore } from "react";
import type { EnvironmentHost, EnvironmentView } from "./environment-host";

/** The Environment_Host's current view; re-renders on every change. */
export function useEnvironmentHost(host: EnvironmentHost): EnvironmentView {
  return useSyncExternalStore(host.subscribe, host.getState, host.getState);
}
