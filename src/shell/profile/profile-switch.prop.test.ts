import "fake-indexeddb/auto";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEMO_PROFILE_ID, createIndexedDbStore, isOwnProfileId } from "../../core/store";
import { arbRecord } from "../../core/store/testing/arbitraries";
import type { StoreRecord } from "../../core/store";
import { createRandom } from "../../core/time/random";
import { APPS_COLLECTION } from "../birth/birth-handler";
import { createIdbKeyvalBackend } from "../store/idb-keyval-backend";
import { createDeviceRecordStore } from "./device-record";
import { installedAppsFor, ownProfileDefaults, startOwnProfile } from "./profile-switch";
import { SHELL_COLLECTIONS, defineShellCollections } from "./shell-collections";

/**
 * Property 5: A new Own_Profile holds no Demo_Data.
 *
 * **Validates: Requirements 15.9**
 *
 * Whatever the demo Profile holds in any shell Collection, and whatever the
 * seed, a new Own_Profile holds only the `ownProfileDefaults()` records in its
 * non-system-source Collections, and no app is installed from it.
 */

const sortById = (records: StoreRecord[]): StoreRecord[] =>
  [...records].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

const arbRecords = fc.uniqueArray(arbRecord, { selector: (record) => record.id, minLength: 0, maxLength: 4 });

let runCounter = 0;

describe("Property 5: a new Own_Profile holds no Demo_Data", () => {
  it("holds exactly the defaults and installs no app, for any demo contents and seed", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(arbRecords, { minLength: SHELL_COLLECTIONS.length, maxLength: SHELL_COLLECTIONS.length }),
        fc.integer({ min: 0, max: 0xffffffff }),
        async (demoRecords, seed) => {
          runCounter += 1;
          const { store } = await createIndexedDbStore(
            createIdbKeyvalBackend(`clayos-p5-${runCounter}`, "store"),
          );

          defineShellCollections(store, DEMO_PROFILE_ID);
          for (const [index, schema] of SHELL_COLLECTIONS.entries()) {
            for (const record of demoRecords[index] ?? []) {
              await store.put(DEMO_PROFILE_ID, schema.name, record);
            }
          }

          const newId = await startOwnProfile({
            store,
            device: createDeviceRecordStore(),
            random: createRandom(seed),
          });
          expect(isOwnProfileId(newId)).toBe(true);

          const defaults = ownProfileDefaults();
          for (const schema of store.listCollections(newId)) {
            if (schema.systemSource) continue;
            const expected = defaults
              .filter((entry) => entry.collection === schema.name)
              .map((entry) => entry.record);
            expect(sortById(await store.read(newId, schema.name))).toEqual(sortById(expected));
          }

          // Every default lands in a Collection the new Profile has.
          const names = new Set(store.listCollections(newId).map((schema) => schema.name));
          for (const { collection } of defaults) expect(names.has(collection)).toBe(true);

          // Nothing was read from the apps Collection, so nothing is installed.
          const saved = await store.read(newId, APPS_COLLECTION);
          expect(saved).toEqual([]);
          expect(installedAppsFor(newId, [])).toEqual([]);
        },
      ),
      { numRuns: 100 },
    );
  }, 120_000);
});
