import { DEMO_PROFILE_ID, createProfile } from "../../core/store";
import type { DataStore, StoreRecord } from "../../core/store";
import type { Random } from "../../core/time/random";
import { DEMO_GENOMES } from "../../demo/genomes";
import type { InstalledApp } from "../desktop/Desktop";
import type { DeviceRecordStore } from "./device-record";
import { defineShellCollections } from "./shell-collections";

/** The demo apps, in Dock order, carrying genome, gen and born. */
function demoApps(): InstalledApp[] {
  return DEMO_GENOMES.map((genome) => ({
    id: genome.id,
    species: genome.species,
    gen: genome.gen,
    born: new Date(genome.born),
    genome,
  }));
}

/** The only records a new Own_Profile starts with: Focused mode and Pilot_Mode on. */
export function ownProfileDefaults(): { collection: string; record: StoreRecord }[] {
  return [
    { collection: "settings", record: { id: "settings", systemMode: "focused", appModes: {} } },
    {
      collection: "specimens",
      record: { id: "evolution-meta", kind: "meta", pilotMode: true, nextSpecimenNumber: 1 },
    },
  ];
}

/**
 * Creates an empty Own_Profile: defines the shell Collections, writes the
 * defaults, then records it as the active Profile on this device.
 */
export async function startOwnProfile(deps: {
  store: DataStore;
  device: DeviceRecordStore;
  random: Random;
}): Promise<string> {
  const id = createProfile(deps.random);
  defineShellCollections(deps.store, id);
  for (const { collection, record } of ownProfileDefaults()) {
    await deps.store.put(id, collection, record);
  }
  // Keep the Language_Setting the user chose.
  const language = (await deps.device.read().catch(() => null))?.language;
  await deps.device.write({
    format: 1,
    activeProfileId: id,
    ownProfileId: id,
    ...(language ? { language } : {}),
  });
  return id;
}

/** The one place that decides whether the Demo_Genomes appear: the demo Profile only. */
export function installedAppsFor(profileId: string, saved: readonly InstalledApp[]): InstalledApp[] {
  if (profileId !== DEMO_PROFILE_ID) return [...saved];
  const demo = demoApps();
  return [...demo, ...saved.filter((app) => !demo.some((d) => d.id === app.id))];
}
