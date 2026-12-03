import { genomeContentKey } from "../../../../core/evolution/content-key";
import { applyMutation } from "../../../../core/evolution/mutation-apply";
import type { MutationProposal } from "../../../../core/evolution/proposal";
import type { AppGenome } from "../../../../core/genome";
import { DEMO_STORE_SCHEMA } from "../../../../demo/store-schema";
import { DEMO_GENOMES } from "../../../../demo/genomes";
import { FIXTURE_CACHE, FIXTURE_RECORDED_AT } from "../../_birth/testing/fixture-cache";
import { MutationCacheEntrySchema, type MutationCache } from "../mutation-cache";

/** Candidate values tried in turn for a prop; the first one `applyMutation` accepts is kept. */
const TRY_VALUES: readonly (string | number | boolean)[] = ["Fixture", 1, 2, true, false];

/** A `changeProp` proposal that `applyMutation` accepts on `genome`, found by a deterministic scan. */
function findChangeProp(genome: AppGenome): MutationProposal {
  const ctx = { schema: DEMO_STORE_SCHEMA, version: 2, now: new Date(FIXTURE_RECORDED_AT) };
  for (const block of genome.blocks) {
    for (const key of Object.keys(block.props)) {
      for (const value of TRY_VALUES) {
        const proposal: MutationProposal = {
          operator: { op: "changeProp", blockId: block.id, key, value },
          hypothesis: "A small change to one prop should save a step.",
          nickname: "Fixture tweak",
        };
        if (applyMutation(genome, proposal, ctx).kind === "candidate") return proposal;
      }
    }
  }
  throw new Error(`no fixture changeProp is accepted on ${genome.id}`);
}

const GENOMES: readonly AppGenome[] = [
  ...DEMO_GENOMES,
  ...FIXTURE_CACHE.flatMap((entry) => ("genome" in entry.answer ? [entry.answer.genome] : [])),
];

function build(): MutationCache {
  const seen = new Set<string>();
  const entries = [];
  for (const genome of GENOMES) {
    const contentKey = genomeContentKey(genome);
    if (seen.has(contentKey)) continue;
    seen.add(contentKey);
    entries.push(
      MutationCacheEntrySchema.parse({
        contentKey,
        genomeId: genome.id,
        proposal: findChangeProp(genome),
        recordedWith: "fixture-primary-model",
        recordedAt: FIXTURE_RECORDED_AT,
      }),
    );
  }
  return entries;
}

/** One hand-built, schema-valid entry per distinct Genome_Content_Key of the Demo_Genomes and the birth fixtures. */
export const FIXTURE_MUTATION_CACHE: MutationCache = build();
