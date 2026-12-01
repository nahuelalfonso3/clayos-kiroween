import { z } from "zod";
import type { FitnessMode } from "./types";

const ModeSchema = z.enum(["focused", "free"]);

/** The stored `settings` record: the System_Mode and the per-app overrides. */
export const SettingsRecordSchema = z.strictObject({
  id: z.literal("settings"),
  systemMode: ModeSchema,
  appModes: z.record(z.string().min(1), ModeSchema),
});

export type Settings = Pick<z.infer<typeof SettingsRecordSchema>, "systemMode" | "appModes">;

export const DEFAULT_SETTINGS: Settings = { systemMode: "focused", appModes: {} };

/** The override of the species when it has its own entry, the System_Mode otherwise. */
export function effectiveMode(settings: Settings, species: string): FitnessMode {
  return Object.hasOwn(settings.appModes, species) ? settings.appModes[species]! : settings.systemMode;
}

/** A new Settings with one override set, or removed when `mode` is null. Other entries are copied. */
export function setAppMode(settings: Settings, species: string, mode: FitnessMode | null): Settings {
  const appModes: Record<string, FitnessMode> = {};
  for (const key of Object.keys(settings.appModes)) {
    if (key === species) continue;
    // defineProperty keeps keys such as `__proto__` as own entries.
    Object.defineProperty(appModes, key, {
      value: settings.appModes[key],
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  if (mode !== null) {
    Object.defineProperty(appModes, species, { value: mode, enumerable: true, writable: true, configurable: true });
  }
  return { systemMode: settings.systemMode, appModes };
}

export function setSystemMode(settings: Settings, mode: FitnessMode): Settings {
  return { systemMode: mode, appModes: { ...settings.appModes } };
}

/** Reads the `settings` record; DEFAULT_SETTINGS when it is absent or invalid. */
export function loadSettings(records: readonly unknown[]): Settings {
  for (const record of records) {
    if (typeof record !== "object" || record === null || (record as { id?: unknown }).id !== "settings") continue;
    const parsed = SettingsRecordSchema.safeParse(record);
    if (parsed.success) return { systemMode: parsed.data.systemMode, appModes: parsed.data.appModes };
  }
  return { systemMode: DEFAULT_SETTINGS.systemMode, appModes: {} };
}
