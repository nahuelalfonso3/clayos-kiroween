import { z } from "zod";
import { BlockSchema } from "../genome/schema";
import { oneSentence, shortName } from "./text-rules";

const Props = z.record(z.string(), z.json());

/**
 * The seven Mutation_Operators. The schema accepts any block (including `custom`)
 * and any integer position, so every bad proposal is expressible; `applyMutation`
 * rejects the bad ones with a reason.
 */
export const MutationOperatorSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("addBlock"), at: z.int(), block: BlockSchema }),
  z.strictObject({ op: z.literal("removeBlock"), blockId: z.string() }),
  z.strictObject({ op: z.literal("moveBlock"), blockId: z.string(), to: z.int() }),
  // An absent `value` deletes the key.
  z.strictObject({
    op: z.literal("changeProp"),
    blockId: z.string(),
    key: z.string(),
    value: z.json().exactOptional(),
  }),
  z.strictObject({ op: z.literal("swapType"), blockId: z.string(), type: z.string(), props: Props }),
  z.strictObject({
    op: z.literal("mergeBlocks"),
    blockIds: z.tuple([z.string(), z.string()]),
    block: BlockSchema,
  }),
  z.strictObject({
    op: z.literal("splitBlock"),
    blockId: z.string(),
    blocks: z.tuple([BlockSchema, BlockSchema]),
  }),
]);

export type MutationOperator = z.infer<typeof MutationOperatorSchema>;

export const MutationProposalSchema = z.strictObject({
  operator: MutationOperatorSchema,
  /** Trimmed, non-empty, at most 200 characters, no line break. */
  hypothesis: oneSentence(200),
  /** Trimmed, non-empty, at most 24 characters, no line break. */
  nickname: shortName(24),
});

export type MutationProposal = z.infer<typeof MutationProposalSchema>;
