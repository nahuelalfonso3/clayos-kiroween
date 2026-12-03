import { z } from "zod";
import type { DataStore, StoreRecord } from "../../core/store";
import type { IconLayout } from "./icon-layout";

export const ICONS_COLLECTION = "desktop-icons";
export const ICON_LAYOUT_ID = "layout";

/** The one Icon_Layout record of a Profile (design decision 6). */
export const IconLayoutRecordSchema = z.strictObject({
  id: z.literal(ICON_LAYOUT_ID),
  cells: z
    .array(
      z.strictObject({
        species: z.string().min(1).max(120),
        col: z.int().min(0).max(999),
        row: z.int().min(0).max(999),
      }),
    )
    .max(500),
});

export type IconLayoutRecord = z.infer<typeof IconLayoutRecordSchema>;

/** Missing or invalid record → `{}`. Duplicate species keep the first entry. */
export async function readIconLayout(store: DataStore, profileId: string): Promise<IconLayout> {
  let records: StoreRecord[];
  try {
    records = await store.read(profileId, ICONS_COLLECTION);
  } catch {
    return {};
  }
  const record = records.find((r) => r.id === ICON_LAYOUT_ID);
  const parsed = IconLayoutRecordSchema.safeParse(record);
  if (!parsed.success) return {};
  const layout: Record<string, { col: number; row: number }> = {};
  for (const { species, col, row } of parsed.data.cells) {
    if (!Object.hasOwn(layout, species)) layout[species] = { col, row };
  }
  return layout;
}

const queues = new WeakMap<DataStore, Map<string, Promise<void>>>();

/**
 * Writes the whole record. Writes of one Profile run in call order. A failed write rejects its own
 * promise only: the queue goes on, and the next call writes the whole layout again.
 */
export function writeIconLayout(store: DataStore, profileId: string, layout: IconLayout): Promise<void> {
  const record: IconLayoutRecord = {
    id: ICON_LAYOUT_ID,
    cells: Object.entries(layout).map(([species, { col, row }]) => ({ species, col, row })),
  };
  let byProfile = queues.get(store);
  if (!byProfile) queues.set(store, (byProfile = new Map()));
  const previous = byProfile.get(profileId) ?? Promise.resolve();
  const run = previous.then(() => store.put(profileId, ICONS_COLLECTION, record as unknown as StoreRecord));
  byProfile.set(
    profileId,
    run.catch(() => {}),
  );
  return run;
}
