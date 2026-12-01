import {
  loadSettings,
  setAppMode as applyAppMode,
  setSystemMode as applySystemMode,
  type Settings,
} from "../../core/evolution/mode";
import type { FitnessMode } from "../../core/evolution/types";
import type { DataStore } from "../../core/store";

export interface SettingsHost {
  get(): Settings;
  subscribe(listener: (settings: Settings) => void): () => void;
  /** Requirement 12.3 */
  setSystemMode(mode: FitnessMode): void;
  /** Requirements 13.3, 13.4. `null` removes the override. */
  setAppMode(species: string, mode: FitnessMode | null): void;
}

export interface SettingsHostDeps {
  store: DataStore;
  profileId: string;
  /** The records read from the `settings` collection at load. */
  initial: readonly unknown[];
}

/**
 * Holds the System_Mode and the per-app overrides of a Profile. Each change updates
 * memory at once, notifies listeners, and queues one `put` of the whole `settings`
 * record. A failed write keeps the memory value; the next change rewrites the record.
 */
export function createSettingsHost(deps: SettingsHostDeps): SettingsHost {
  let settings = loadSettings(deps.initial);
  const listeners = new Set<(settings: Settings) => void>();
  let queue: Promise<void> = Promise.resolve();

  const persist = (): void => {
    const snapshot = settings;
    queue = queue.then(() =>
      deps.store
        .put(deps.profileId, "settings", {
          id: "settings",
          systemMode: snapshot.systemMode,
          appModes: { ...snapshot.appModes },
        })
        .catch(() => undefined),
    );
  };

  const change = (next: Settings): void => {
    settings = next;
    persist();
    for (const listener of [...listeners]) listener(settings);
  };

  return {
    get: () => settings,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setSystemMode: (mode) => change(applySystemMode(settings, mode)),
    setAppMode: (species, mode) => change(applyAppMode(settings, species, mode)),
  };
}
