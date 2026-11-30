import en from "../../../../i18n/en.json";
import { DEMO_GENOMES } from "../../../../demo/genomes";
import type { BornAnswer } from "../birth-answer";
import { CacheEntrySchema, type CacheEntry, type ResponseCache } from "../response-cache";
import { stamp } from "../stamping";

/** When the fixture entries pretend to have been recorded. */
export const FIXTURE_RECORDED_AT = "2026-01-05T12:00:00.000Z";

const SUGGESTIONS = en as Record<string, string>;

/** The six Demo_Path_Requests: three named in the demo, three suggestion chips read from en.json. */
export const DEMO_PATH_REQUESTS: readonly string[] = [
  "a 7-minute workout",
  "track what I spend",
  "tech news without the feed",
  SUGGESTIONS["request-bar.suggestion-1"]!,
  SUGGESTIONS["request-bar.suggestion-2"]!,
  SUGGESTIONS["request-bar.suggestion-3"]!,
];

/** Which bundled demo genome each request's fixture entry is built from (index into DEMO_GENOMES). */
const GENOME_INDEX = [0, 1, 2, 1, 0, 2] as const;

function entryFor(request: string, index: number): CacheEntry {
  const base = DEMO_GENOMES[GENOME_INDEX[index]!]!;
  const answer: BornAnswer = {
    classification: "buildable",
    genome: stamp(base, { request, now: FIXTURE_RECORDED_AT }),
    origin: index % 2 === 0 ? "model" : "fallback-model",
  };
  return CacheEntrySchema.parse({
    requests: [request],
    answer,
    recordedWith: index % 2 === 0 ? "fixture-primary-model" : "fixture-fallback-model",
    recordedAt: FIXTURE_RECORDED_AT,
  });
}

/** One hand-built, schema-valid Fixture_Cache_Entry per Demo_Path_Request. */
export const FIXTURE_CACHE: ResponseCache = DEMO_PATH_REQUESTS.map(entryFor);
