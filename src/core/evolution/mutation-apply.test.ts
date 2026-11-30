import { describe, expect, it } from "vitest";
import spendingRaw from "../../demo/genomes/spending-v1.json";
import type { AppGenome, Block } from "../genome/schema";
import { parseAppGenome } from "../genome/validate";
import type { CollectionSchema } from "../store";
import { applyMutation, type ApplyContext, type ApplyResult } from "./mutation-apply";
import type { MutationOperator, MutationProposal } from "./proposal";
import type { DiscardReason } from "./types";

const parsed = parseAppGenome(spendingRaw);
if (!parsed.ok) throw new Error("spending-v1 must validate");
const spending: AppGenome = parsed.value;

const NOW = new Date("2026-11-25T10:00:00Z");
const schema: CollectionSchema[] = [
  { name: "expenses", fields: ["amount", "note"], systemSource: false },
  { name: "notes", fields: ["text"], systemSource: false },
  { name: "news", fields: ["title", "summary", "source", "url"], systemSource: true },
];
const ctx = (over: Partial<ApplyContext> = {}): ApplyContext => ({ schema, version: 3, now: NOW, ...over });

const proposal = (operator: MutationOperator): MutationProposal => ({
  operator,
  hypothesis: "One change answers the question faster",
  nickname: "Quick one",
});

const withGenome = (over: Partial<AppGenome>): AppGenome => ({ ...spending, ...over });
const ids = (r: ApplyResult): string[] => {
  if (r.kind !== "candidate") throw new Error(`expected a candidate, got ${r.reason}: ${r.detail}`);
  return r.candidate.blocks.map((b) => b.id);
};
const reasonOf = (r: ApplyResult): DiscardReason => {
  if (r.kind !== "discarded") throw new Error("expected a discard");
  return r.reason;
};
const candidateOf = (r: ApplyResult): AppGenome => {
  if (r.kind !== "candidate") throw new Error(`expected a candidate, got ${r.reason}: ${r.detail}`);
  return r.candidate;
};

const textBlock = (id: string, extra: Partial<Block> = {}): Block =>
  ({ id, type: "text", props: { template: "hi" }, ...extra }) as Block;
const apply = (g: AppGenome, op: MutationOperator, c = ctx()) => applyMutation(g, proposal(op), c);

describe("applyMutation: operators on spending-v1", () => {
  it("addBlock inserts at the position", () => {
    expect(ids(apply(spending, { op: "addBlock", at: 1, block: textBlock("note") }))).toEqual([
      "log", "note", "total", "week", "list",
    ]);
  });

  it("removeBlock drops the block", () => {
    expect(ids(apply(spending, { op: "removeBlock", blockId: "week" }))).toEqual(["log", "total", "list"]);
  });

  it("moveBlock puts the block at the final index", () => {
    expect(ids(apply(spending, { op: "moveBlock", blockId: "list", to: 0 }))).toEqual([
      "list", "log", "total", "week",
    ]);
  });

  it("changeProp sets the value and leaves the other props", () => {
    const c = candidateOf(apply(spending, { op: "changeProp", blockId: "week", key: "days", value: 14 }));
    expect(c.blocks[2]?.props).toEqual({ days: 14, field: "amount" });
  });

  it("changeProp without a value deletes the key", () => {
    const c = candidateOf(apply(spending, { op: "changeProp", blockId: "week", key: "days" }));
    expect(c.blocks[2]?.props).toEqual({ field: "amount" });
  });

  it("swapType keeps id, reads and writes and takes the new props", () => {
    const c = candidateOf(apply(spending, { op: "swapType", blockId: "week", type: "cards", props: { size: "s" } }));
    expect(c.blocks[2]).toEqual({ id: "week", type: "cards", props: { size: "s" }, reads: "expenses" });
    const w = candidateOf(apply(spending, { op: "swapType", blockId: "log", type: "text", props: { template: "x" } }));
    expect(w.blocks[0]).toEqual({ id: "log", type: "text", props: { template: "x" }, writes: "expenses" });
  });

  it("mergeBlocks lands at the lower index", () => {
    const merged = textBlock("summary", { reads: "expenses" });
    expect(ids(apply(spending, { op: "mergeBlocks", blockIds: ["list", "total"], block: merged }))).toEqual([
      "log", "summary", "week",
    ]);
  });

  it("splitBlock replaces the block with two at its index", () => {
    const x = { id: "list-a", type: "list", props: {}, reads: "expenses" } as Block;
    const y = { id: "list-b", type: "list", props: {}, reads: "expenses" } as Block;
    expect(ids(apply(spending, { op: "splitBlock", blockId: "list", blocks: [x, y] }))).toEqual([
      "log", "total", "week", "list-a", "list-b",
    ]);
  });

  it("stamps the Candidate for version 3", () => {
    const c = candidateOf(apply(spending, { op: "removeBlock", blockId: "week" }));
    expect(c).toMatchObject({
      format: 1,
      id: "spending-v3",
      species: "spending",
      gen: 2,
      parents: ["spending-v1"],
      born: NOW.toISOString(),
      request: spending.request,
      purpose: spending.purpose,
      environments: spending.environments,
      locked: [],
      hypothesis: "One change answers the question faster",
    });
    expect(parseAppGenome(c).ok).toBe(true);
  });
});

describe("applyMutation: one example per DiscardReason", () => {
  const cases: [DiscardReason, () => ApplyResult][] = [
    ["unknown-block", () => apply(spending, { op: "removeBlock", blockId: "nope" })],
    ["bad-position", () => apply(spending, { op: "addBlock", at: 9, block: textBlock("n") })],
    ["custom-type", () =>
      apply(spending, {
        op: "addBlock",
        at: 0,
        block: { id: "c", type: "custom", piece: "p", props: {} } as Block,
      })],
    ["custom-type", () => apply(spending, { op: "swapType", blockId: "week", type: "sparkle", props: {} })],
    ["block-count", () => {
      const twelve = Array.from({ length: 12 }, (_, i) => textBlock(`t${i}`));
      return apply(withGenome({ blocks: twelve }), { op: "addBlock", at: 0, block: textBlock("extra") });
    }],
    ["block-count", () => {
      const one = withGenome({ blocks: [textBlock("only")] });
      return apply(one, { op: "removeBlock", blockId: "only" });
    }],
    ["duplicate-id", () => apply(spending, { op: "addBlock", at: 0, block: textBlock("log") })],
    ["no-change", () => apply(spending, { op: "moveBlock", blockId: "list", to: 3 })],
    ["no-change", () => apply(spending, { op: "changeProp", blockId: "week", key: "days", value: 7 })],
    ["invalid-genome", () => apply(spending, { op: "removeBlock", blockId: "week" }, ctx({ now: new Date(NaN) }))],
    ["not-bindable", () =>
      apply(spending, { op: "addBlock", at: 0, block: textBlock("s", { reads: "secrets" }) })],
    ["lost-binding", () => apply(spending, { op: "removeBlock", blockId: "log" })],
    ["touches-lock", () =>
      apply(withGenome({ locked: ["blocks.log.props.fields"] }), {
        op: "changeProp",
        blockId: "log",
        key: "fields",
        value: [],
      })],
  ];

  it.each(cases.map(([reason, run], i) => [`${reason} #${i}`, reason, run] as const))(
    "%s",
    (_name, reason, run) => {
      expect(reasonOf(run())).toBe(reason);
    },
  );
});

describe("applyMutation: locks", () => {
  const locked = withGenome({ locked: ["blocks.log", "blocks.list"] });

  it("reordering two locked blocks touches the lock", () => {
    expect(reasonOf(apply(locked, { op: "moveBlock", blockId: "list", to: 0 }))).toBe("touches-lock");
  });

  it("moving an unlocked block around locked ones is accepted", () => {
    expect(ids(apply(locked, { op: "moveBlock", blockId: "total", to: 3 }))).toEqual([
      "log", "week", "list", "total",
    ]);
  });

  it("removing a locked sole writer reports lost-binding, not touches-lock", () => {
    expect(reasonOf(apply(locked, { op: "removeBlock", blockId: "log" }))).toBe("lost-binding");
  });
});

describe("applyMutation: bindings on merge", () => {
  const two = withGenome({
    blocks: [
      textBlock("a", { reads: "expenses" }),
      textBlock("b", { reads: "notes" }),
      textBlock("w", { writes: "expenses" }),
    ],
  });

  it("a merge of blocks reading different collections loses a binding", () => {
    const merged = textBlock("ab", { reads: "expenses" });
    expect(reasonOf(apply(two, { op: "mergeBlocks", blockIds: ["a", "b"], block: merged }))).toBe("lost-binding");
  });

  it("a merged block that carries the union of reads and writes is accepted", () => {
    const rw = withGenome({
      blocks: [textBlock("r", { reads: "expenses" }), textBlock("w", { writes: "expenses" })],
    });
    const union = textBlock("rw", { reads: "expenses", writes: "expenses" });
    const c = candidateOf(apply(rw, { op: "mergeBlocks", blockIds: ["r", "w"], block: union }));
    expect(c.blocks).toEqual([union]);
    const dropsWrites = textBlock("rw", { reads: "expenses" });
    expect(reasonOf(apply(rw, { op: "mergeBlocks", blockIds: ["r", "w"], block: dropsWrites }))).toBe("lost-binding");
  });
});

describe("applyMutation: custom blocks", () => {
  const custom = { id: "gadget", type: "custom", piece: "piece-1", props: { a: 1 }, reads: "expenses" } as Block;
  const withCustom = withGenome({ blocks: [...spending.blocks, custom] });

  it("an Incumbent custom block is preserved while another block changes", () => {
    const c = candidateOf(apply(withCustom, { op: "changeProp", blockId: "week", key: "days", value: 14 }));
    expect(c.blocks.at(-1)).toEqual(custom);
  });

  it("a newly added custom block is rejected even when the Incumbent has one", () => {
    const added = { id: "gadget2", type: "custom", piece: "piece-2", props: {} } as Block;
    expect(reasonOf(apply(withCustom, { op: "addBlock", at: 0, block: added }))).toBe("custom-type");
  });
});
