import type { AppGenome } from "../../../core/genome";
import type { CollectionSchema } from "../../../core/store";
import { FITNESS_CONFIG } from "../../../core/evolution/fitness-config";
import { INTERNAL_COLLECTIONS } from "../_birth/bindable";
import { KIT_PIECES } from "../_birth/kit-pieces";
import type { FitnessSummary } from "../../../core/evolution/types";

/**
 * The mutation prompt, in two parts. The Fixed_Prompt is the same for every mutation of a
 * build (so it can be cached); the Request_Context holds only the Incumbent, its
 * Fitness_Summary and the Store_Schema. Pure: imports nothing from src/shell, src/kit or src/ai.
 */

const INSTRUCTIONS = `You are the mutation engine of ClayOS, an AI-native OS shell where every app is born for one person and evolves around them.
You never write code. You propose exactly one small, reversible change to a genome (a JSON recipe of kit pieces bound to collections of a shared store), plus a hypothesis. ClayOS then tries the changed version against the current one and keeps the fitter.

How to answer:
1. Read the Incumbent genome, its Fitness_Summary and the Store_Schema in the request context.
2. Choose exactly one operator (see Operators) that should make the app serve this person better: fewer steps, less time, fewer abandons, fewer undos, reopens and searches.
3. Write "hypothesis": one honest sentence of at most 200 characters, on one line, saying what the change should improve (for example "Showing the total first answers the question in 1 glance instead of 3 scrolls").
4. Write "nickname": a short name for the new version, at most 24 characters, on one line.
5. Do not return ids, generation, parents or dates. ClayOS stamps them.
6. Plain, warm wording, no markdown.

Rules for the change:
- One operator only, and a real change: the blocks must end up different from the Incumbent's.
- Use only the eight kit pieces. Never use or add a "custom" block, and never remove, change or move a "custom" block the genome already has.
- Never touch a locked path: the Incumbent's "locked" list names paths such as "blocks.log.props.fields" or "blocks.list". Do not change the value at a locked path, and do not change the relative order of locked blocks.
- Never drop a "reads" or "writes" binding of the Incumbent. A merged block carries the union of the pair's bindings.
- "reads" and "writes" name only collections of the Store_Schema. Never write to a collection with systemSource true. Never invent a new collection.
- The genome keeps 1 to 12 blocks, with unique block ids.
- A proposal that breaks a rule is discarded.`;

const OPERATORS = `Operators (the "operator" field; "op" names it). Blocks use the wire shape { "id", "type", "propsJson", "reads"?, "writes"? }, where "propsJson" is the block's props object written as a JSON string (for example "{\\"fields\\":[\\"title\\"]}") that must parse as a JSON object:
- addBlock { op, at, block }: insert a new block at position "at" (0 to the current block count). The id must be new. Discarded when the result has more than 12 blocks.
- removeBlock { op, blockId }: remove the block. Discarded when it is the last block, when it drops a reads/writes binding, or when it is locked.
- moveBlock { op, blockId, to }: move the block to position "to" (0 to count - 1). Discarded when the final order is the same, or when the order of locked blocks changes.
- changeProp { op, blockId, key, valueJson? }: set one prop of a block to the JSON value in "valueJson"; leave "valueJson" out to delete the key. Discarded when the value is equal to the current one or the path is locked.
- swapType { op, blockId, type, propsJson }: change the block's kit piece and give it new props. The id, "reads" and "writes" stay. Discarded when the type is the same.
- mergeBlocks { op, blockIds, block }: replace exactly two blocks (blockIds has two different ids) by one new block that takes the position of the earlier one. The new block must keep every reads/writes binding of the pair.
- splitBlock { op, blockId, blocks }: replace one block by exactly two new blocks (blocks has two entries with new, different ids) at its position. Together they must keep its bindings.
Every proposal is discarded when the result does not validate, binds outside the Store_Schema, or touches a lock.`;

const FITNESS_FORMULA = `Fitness (lower is better), which decides which version survives:
fitness = median task duration in seconds + ${FITNESS_CONFIG.stepWeight} x median steps + ${FITNESS_CONFIG.abandonPenalty} x abandon rate + ${FITNESS_CONFIG.regretPenalty} x (undo rate + reopen rate + search rate).
Steps are taps, keystroke bursts and scrolls per task. The abandon rate is the share of tasks left unfinished. The undo, reopen and search rates are the shares of tasks where the person undid something, reopened the app within 2 minutes, or searched for something the version hid.
In Free mode the duration term is left out and only effort and regret count.
Faster is not always better: hiding information the person needed shows up as undos, reopens and searches, which cost more than the seconds saved. Aim at the worst term in the Fitness_Summary, and never trade information away for speed.`;

function json(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

/** Builds the Fixed_Prompt: instructions, operators, kit pieces and the Fitness_Formula in words. */
export function buildMutationFixedPrompt(): string {
  return [INSTRUCTIONS, OPERATORS, KIT_PIECES, FITNESS_FORMULA].join("\n\n---\n\n");
}

/** Computed once at module load; byte-identical for every mutation of this build. */
export const MUTATION_FIXED_PROMPT: string = buildMutationFixedPrompt();

/**
 * The Request_Context: the Incumbent, its Fitness_Summary and the Store_Schema without
 * Internal_Collections. No record, no Profile id, no IP address.
 */
export function buildMutationContext(input: {
  genome: AppGenome;
  fitness: FitnessSummary;
  collections: readonly CollectionSchema[];
}): string {
  const collections = input.collections
    .filter((collection) => !INTERNAL_COLLECTIONS.includes(collection.name))
    .map(({ name, fields, systemSource }) => ({ name, fields, systemSource }));
  return `Incumbent genome:\n${json(input.genome)}\n\nFitness_Summary:\n${json(input.fitness)}\n\nStore_Schema:\n${json(collections)}`;
}
