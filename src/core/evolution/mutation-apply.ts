import { isBindableGenome } from "../genome/bindable";
import { KIT_TYPES } from "../genome/kit-types";
import type { AppGenome, Block } from "../genome/schema";
import { parseAppGenome } from "../genome/validate";
import type { CollectionSchema } from "../store";
import { deepEqual, lockedOrderChanged, touches } from "./paths";
import type { MutationProposal } from "./proposal";
import type { DiscardReason } from "./types";

export type Discarded = { kind: "discarded"; reason: DiscardReason; detail: string };
export type Candidate = { kind: "candidate"; candidate: AppGenome };
export type ApplyResult = Candidate | Discarded;

export interface ApplyContext {
  /** Store_Schema, Internal_Collections excluded. */
  schema: readonly CollectionSchema[];
  /** The Version_Number of the Candidate. */
  version: number;
  now: Date;
}

const MAX_BLOCKS = 12;

function discard(reason: DiscardReason, detail: string): Discarded {
  return { kind: "discarded", reason, detail };
}

/** An operator step: the new block list, or a discard. */
type Built = { blocks: Block[] } | Discarded;

function isDiscard(x: Built): x is Discarded {
  return "kind" in x;
}

function indexOfId(blocks: readonly Block[], id: string): number {
  return blocks.findIndex((b) => b.id === id);
}

/** Apply the proposal's operator to the Incumbent's blocks. Operator-specific discards only. */
function buildBlocks(blocks: readonly Block[], op: MutationProposal["operator"]): Built {
  const n = blocks.length;
  switch (op.op) {
    case "addBlock": {
      if (op.at < 0 || op.at > n) return discard("bad-position", `at ${op.at} is outside [0, ${n}]`);
      if (indexOfId(blocks, op.block.id) !== -1) return discard("duplicate-id", `id ${op.block.id} exists`);
      if (n + 1 > MAX_BLOCKS) return discard("block-count", "more than 12 blocks");
      const next = [...blocks];
      next.splice(op.at, 0, op.block);
      return { blocks: next };
    }
    case "removeBlock": {
      const i = indexOfId(blocks, op.blockId);
      if (i === -1) return discard("unknown-block", `no block ${op.blockId}`);
      if (n - 1 < 1) return discard("block-count", "fewer than 1 block");
      return { blocks: blocks.filter((_, k) => k !== i) };
    }
    case "moveBlock": {
      const i = indexOfId(blocks, op.blockId);
      if (i === -1) return discard("unknown-block", `no block ${op.blockId}`);
      if (op.to < 0 || op.to > n - 1) return discard("bad-position", `to ${op.to} is outside [0, ${n - 1}]`);
      const next = blocks.filter((_, k) => k !== i);
      next.splice(op.to, 0, blocks[i] as Block);
      if (next.every((b, k) => b === blocks[k])) return discard("no-change", "the final order is the same");
      return { blocks: next };
    }
    case "changeProp": {
      const i = indexOfId(blocks, op.blockId);
      if (i === -1) return discard("unknown-block", `no block ${op.blockId}`);
      if (op.key === "__proto__") return discard("invalid-genome", "reserved prop key");
      const block = blocks[i] as Block;
      const has = Object.hasOwn(block.props, op.key);
      const props: Block["props"] = {};
      for (const [k, v] of Object.entries(block.props)) {
        if (k !== op.key) props[k] = v;
      }
      if (op.value === undefined) {
        if (!has) return discard("no-change", `prop ${op.key} is already absent`);
      } else {
        if (has && deepEqual(block.props[op.key], op.value)) return discard("no-change", "equal value");
        props[op.key] = op.value;
      }
      const next = [...blocks];
      next[i] = { ...block, props } as Block;
      return { blocks: next };
    }
    case "swapType": {
      const i = indexOfId(blocks, op.blockId);
      if (i === -1) return discard("unknown-block", `no block ${op.blockId}`);
      const block = blocks[i] as Block;
      if (!(KIT_TYPES as readonly string[]).includes(op.type)) {
        return discard("custom-type", `type ${op.type} is not a kit piece`);
      }
      if (op.type === block.type) return discard("no-change", "same type");
      const next = [...blocks];
      next[i] = {
        id: block.id,
        type: op.type,
        props: op.props,
        ...(block.reads !== undefined ? { reads: block.reads } : {}),
        ...(block.writes !== undefined ? { writes: block.writes } : {}),
      } as Block;
      return { blocks: next };
    }
    case "mergeBlocks": {
      const [a, b] = op.blockIds;
      const ia = indexOfId(blocks, a);
      const ib = indexOfId(blocks, b);
      if (ia === -1 || ib === -1) return discard("unknown-block", "a merged block does not exist");
      if (a === b) return discard("duplicate-id", "the two ids are equal");
      const outside = blocks.filter((_, k) => k !== ia && k !== ib);
      if (outside.some((x) => x.id === op.block.id)) {
        return discard("duplicate-id", `id ${op.block.id} collides with another block`);
      }
      const next = [...outside];
      next.splice(Math.min(ia, ib), 0, op.block);
      return { blocks: next };
    }
    case "splitBlock": {
      const i = indexOfId(blocks, op.blockId);
      if (i === -1) return discard("unknown-block", `no block ${op.blockId}`);
      const [x, y] = op.blocks;
      const outside = blocks.filter((_, k) => k !== i);
      if (x.id === y.id || outside.some((o) => o.id === x.id || o.id === y.id)) {
        return discard("duplicate-id", "a split id collides with another block");
      }
      if (n + 1 > MAX_BLOCKS) return discard("block-count", "more than 12 blocks");
      const next = [...outside];
      next.splice(i, 0, x, y);
      return { blocks: next };
    }
  }
}

function bindings(blocks: readonly Block[]): Set<string> {
  const set = new Set<string>();
  for (const b of blocks) {
    if (b.reads !== undefined) set.add(`reads:${b.reads}`);
    if (b.writes !== undefined) set.add(`writes:${b.writes}`);
  }
  return set;
}

/** Rule 1: shape. Returns a discard or null. */
function checkShape(incumbent: AppGenome, blocks: readonly Block[]): Discarded | null {
  if (blocks.length < 1 || blocks.length > MAX_BLOCKS) return discard("block-count", "needs 1 to 12 blocks");
  if (new Set(blocks.map((b) => b.id)).size !== blocks.length) return discard("duplicate-id", "block ids repeat");
  for (const b of blocks) {
    if (b.type !== "custom") continue;
    const before = incumbent.blocks.find((x) => x.id === b.id);
    if (before === undefined || !deepEqual(before, b)) return discard("custom-type", `custom block ${b.id} is new or changed`);
  }
  for (const before of incumbent.blocks) {
    if (before.type !== "custom") continue;
    const after = blocks.find((x) => x.id === before.id);
    if (after === undefined || !deepEqual(before, after)) {
      return discard("custom-type", `custom block ${before.id} was removed or changed`);
    }
  }
  return null;
}

/**
 * Apply one proposal to the Incumbent. The result is a Viable_Candidate or a
 * `discarded` with the first failing rule as its reason. Never throws.
 */
export function applyMutation(
  incumbent: AppGenome,
  proposal: MutationProposal,
  ctx: ApplyContext,
): ApplyResult {
  try {
    const built = buildBlocks(incumbent.blocks, proposal.operator);
    if (isDiscard(built)) return built;

    // 1. Shape
    const shape = checkShape(incumbent, built.blocks);
    if (shape) return shape;

    // 2. Stamping
    if (Number.isNaN(ctx.now.getTime())) return discard("invalid-genome", "invalid instant");
    const candidate: AppGenome = structuredClone({
      format: 1,
      id: `${incumbent.species}-v${ctx.version}`,
      species: incumbent.species,
      gen: incumbent.gen + 1,
      parents: [incumbent.id],
      born: ctx.now.toISOString(),
      request: incumbent.request,
      purpose: incumbent.purpose,
      environments: incumbent.environments,
      blocks: built.blocks,
      ...(incumbent.end !== undefined ? { end: incumbent.end } : {}),
      locked: incumbent.locked,
      hypothesis: proposal.hypothesis,
    });

    // 3. Valid
    if (!parseAppGenome(candidate).ok) return discard("invalid-genome", "the Candidate does not validate");

    // 4. Bindable, with no New_Collection
    const preserved = new Set(incumbent.blocks.filter((b) => b.type === "custom").map((b) => b.id));
    if (!isBindableGenome(candidate, ctx.schema, undefined, preserved)) {
      return discard("not-bindable", "the Candidate binds outside the Store_Schema");
    }

    // 5. Bindings
    const after = bindings(candidate.blocks);
    for (const pair of bindings(incumbent.blocks)) {
      if (!after.has(pair)) return discard("lost-binding", `the binding ${pair} was lost`);
    }

    // 6. Locks
    for (const path of incumbent.locked) {
      if (touches(incumbent, candidate, path)) return discard("touches-lock", `${path} is locked`);
    }
    if (lockedOrderChanged(incumbent, candidate)) {
      return discard("touches-lock", "the order of the locked blocks changed");
    }

    // 7. Change
    if (deepEqual(incumbent.blocks, candidate.blocks)) return discard("no-change", "the blocks are the same");

    return { kind: "candidate", candidate };
  } catch (error) {
    return discard("invalid-genome", error instanceof Error ? error.message : "unexpected failure");
  }
}
