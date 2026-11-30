import { z } from "zod";
import { KIT_TYPES } from "../../../core/genome";
import { MutationProposalSchema, type MutationProposal } from "../../../core/evolution/proposal";

/**
 * A block as the model writes it. `custom` is absent from the enum, so it can't be proposed.
 * `propsJson` is the `props` object as JSON text: structured output rejects open records.
 */
const WireBlock = z.strictObject({
  id: z.string(),
  type: z.enum(KIT_TYPES),
  propsJson: z.string(),
  reads: z.string().exactOptional(),
  writes: z.string().exactOptional(),
});

/**
 * What the model returns for a mutation. Tuples become arrays (structured output has no
 * tuple support); `toProposal` enforces the two-element rule. Length and one-line rules
 * for the Hypothesis and Nickname are enforced by `MutationProposalSchema`.
 */
export const ModelProposalSchema = z.strictObject({
  operator: z.discriminatedUnion("op", [
    z.strictObject({ op: z.literal("addBlock"), at: z.int(), block: WireBlock }),
    z.strictObject({ op: z.literal("removeBlock"), blockId: z.string() }),
    z.strictObject({ op: z.literal("moveBlock"), blockId: z.string(), to: z.int() }),
    z.strictObject({
      op: z.literal("changeProp"),
      blockId: z.string(),
      key: z.string(),
      valueJson: z.string().exactOptional(),
    }),
    z.strictObject({
      op: z.literal("swapType"),
      blockId: z.string(),
      type: z.enum(KIT_TYPES),
      propsJson: z.string(),
    }),
    z.strictObject({ op: z.literal("mergeBlocks"), blockIds: z.array(z.string()), block: WireBlock }),
    z.strictObject({ op: z.literal("splitBlock"), blockId: z.string(), blocks: z.array(WireBlock) }),
  ]),
  hypothesis: z.string(),
  nickname: z.string(),
});

export type ModelProposal = z.infer<typeof ModelProposalSchema>;

/** Derived once at module load so the schema, and with it the prompt cache, never changes per request. */
export const MODEL_PROPOSAL_JSON_SCHEMA = z.toJSONSchema(ModelProposalSchema);

type WireBlockValue = z.infer<typeof WireBlock>;

function parseProps(json: string, where: string, errors: string[]): Record<string, unknown> | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    errors.push(`${where}.propsJson: not valid JSON`);
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    errors.push(`${where}.propsJson: must be a JSON object`);
    return null;
  }
  return value as Record<string, unknown>;
}

function toBlock(wire: WireBlockValue, where: string, errors: string[]): Record<string, unknown> | null {
  const props = parseProps(wire.propsJson, where, errors);
  if (props === null) return null;
  const { propsJson: _omit, ...rest } = wire;
  return { ...rest, props };
}

/** Parses the JSON strings, enforces the two-element arrays, then validates with `MutationProposalSchema`. */
export function toProposal(
  wire: ModelProposal,
): { ok: true; proposal: MutationProposal } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const op = wire.operator;
  let operator: Record<string, unknown> | null = null;

  switch (op.op) {
    case "addBlock": {
      const block = toBlock(op.block, "operator.block", errors);
      if (block) operator = { op: op.op, at: op.at, block };
      break;
    }
    case "removeBlock":
    case "moveBlock":
      operator = { ...op };
      break;
    case "changeProp": {
      const { valueJson, ...rest } = op;
      if (valueJson === undefined) {
        operator = rest;
        break;
      }
      try {
        operator = { ...rest, value: JSON.parse(valueJson) };
      } catch {
        errors.push("operator.valueJson: not valid JSON");
      }
      break;
    }
    case "swapType": {
      const props = parseProps(op.propsJson, "operator", errors);
      if (props) operator = { op: op.op, blockId: op.blockId, type: op.type, props };
      break;
    }
    case "mergeBlocks": {
      if (op.blockIds.length !== 2) errors.push("operator.blockIds: must hold exactly 2 ids");
      const block = toBlock(op.block, "operator.block", errors);
      if (block && op.blockIds.length === 2) operator = { op: op.op, blockIds: op.blockIds, block };
      break;
    }
    case "splitBlock": {
      if (op.blocks.length !== 2) errors.push("operator.blocks: must hold exactly 2 blocks");
      const blocks = op.blocks.map((b, i) => toBlock(b, `operator.blocks.${i}`, errors));
      if (op.blocks.length === 2 && blocks.every((b) => b !== null)) {
        operator = { op: op.op, blockId: op.blockId, blocks };
      }
      break;
    }
  }

  if (operator === null || errors.length > 0) return { ok: false, errors };

  const parsed = MutationProposalSchema.safeParse({
    operator,
    hypothesis: wire.hypothesis,
    nickname: wire.nickname,
  });
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    };
  }
  return { ok: true, proposal: parsed.data };
}
