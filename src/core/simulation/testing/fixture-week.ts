import arcillaVivaJson from "../../../../genomes/visual/arcilla-viva.json";
import duskJson from "../../../../genomes/visual/dusk.json";
import libraryJson from "../../../../genomes/visual/library.json";
import en from "../../../i18n/en.json";
import { createTranslator } from "../../../i18n/translate";
import { NEWS_COLLECTION, type CollectionSchema } from "../../store";
import { parseVisualGenome, type VisualGenome } from "../../visual/schema";
import { createSimulationMutationSource } from "../mutation-source";
import { runSimulation } from "../run";
import type { SimulatedWeek } from "../types";
import { buildSimulatedWeek } from "../week";
import { FIXTURE_CACHE, FIXTURE_GENOMES } from "./fixture-cache";
import { FIXTURE_CONFIG } from "./fixture-config";

/** Test support: a small, fast Simulated_Week. Only `*.test.ts` files and test support import it. */

const shipped = (json: unknown): VisualGenome => {
  const parsed = parseVisualGenome(json);
  if (!parsed.ok) throw new Error("A shipped visual genome in genomes/visual/ is invalid.");
  return parsed.value;
};

const FIXTURE_SHIPPED: readonly VisualGenome[] = [shipped(arcillaVivaJson), shipped(duskJson), shipped(libraryJson)];

/** The collections the three fixture genomes read and write. */
export const FIXTURE_STORE_SCHEMA: readonly CollectionSchema[] = [
  NEWS_COLLECTION,
  { name: "expenses", fields: ["entry", "label", "amount", "at"], systemSource: false },
];

export const FIXTURE_SEED = 7;

/** Runs the fixture config, genomes and cache through the real engines and builds the week. */
export async function buildFixtureWeek(seed: number = FIXTURE_SEED): Promise<SimulatedWeek> {
  const result = await runSimulation({
    config: FIXTURE_CONFIG,
    seed,
    demoGenomes: FIXTURE_GENOMES,
    schema: FIXTURE_STORE_SCHEMA,
    shipped: FIXTURE_SHIPPED,
    t: createTranslator(en as Record<string, string>),
    source: (clock) => createSimulationMutationSource(FIXTURE_CACHE, { clock }),
  });
  return buildSimulatedWeek(result);
}
