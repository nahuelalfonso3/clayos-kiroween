import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ROOT_PATH, parseAppGenome, type FieldError } from "./validate";

// Unit tests for the app genome validator (Requirements 3.1, 3.6, 3.7, 3.8, 3.9, 3.12).
// Nothing is mocked: the shipped example is read from disk and every other case
// goes through the real `parseAppGenome`.

/** The genome shipped with the `clayos-genome` power. Read, never edited. */
const EXAMPLE_DEV_NEWS_URL = new URL(
  "../../../powers/clayos-genome/skills/write-app-genome/references/example-dev-news.json",
  import.meta.url,
);

/**
 * The `spending-v2` sample from `.kiro/steering/genome-format.md`, copied
 * verbatim. It is inlined, not extracted from the markdown at test time, because
 * parsing a code fence out of a document would be brittle.
 */
const SPENDING_V2_JSON = `{
  "format": 1,
  "id": "spending-v2",
  "species": "spending",
  "gen": 2,
  "parents": ["spending-v1"],
  "born": "2026-11-24T09:12:00Z",
  "request": "Track what I spend",
  "purpose": "Log an expense and see the week's total",
  "environments": ["any"],
  "blocks": [
    { "id": "log", "type": "form", "props": { "fields": [{ "name": "entry", "kind": "free-text", "placeholder": "Coffee 180" }] }, "writes": "expenses" },
    { "id": "total", "type": "text", "props": { "template": "This week: {{sum expenses.amount week}}" }, "reads": "expenses" },
    { "id": "list", "type": "list", "props": { "groupBy": "day" }, "reads": "expenses" }
  ],
  "locked": ["blocks.log.props.fields"],
  "hypothesis": null
}`;

type Json = Record<string, unknown>;

/** A small valid genome. A fresh object each call, so a test can edit it freely. */
function validGenome(): Json {
  return {
    format: 1,
    id: "notes-v1",
    species: "notes",
    gen: 1,
    parents: [],
    born: "2026-11-23T08:30:00Z",
    request: "Keep a few notes",
    purpose: "Write a note and see the latest ones",
    environments: ["any"],
    blocks: [{ id: "all", type: "list", props: {} }],
    locked: [],
    hypothesis: null,
  };
}

/** The first block of a genome built by {@link validGenome}, typed for editing. */
function firstBlock(genome: Json): Json {
  return (genome.blocks as Json[])[0] as Json;
}

/** Fails the test with the errors if the genome is rejected, so a failure explains itself. */
function expectOk(input: unknown) {
  const result = parseAppGenome(input);
  if (!result.ok) {
    throw new Error(`Expected a valid genome, got: ${JSON.stringify(result.errors)}`);
  }
  return result.value;
}

/** The errors of a rejected genome; fails the test if it was accepted. */
function expectErrors(input: unknown): FieldError[] {
  const result = parseAppGenome(input);
  if (result.ok) throw new Error("Expected the genome to be rejected, but it was accepted");
  return result.errors;
}

describe("shipped and documented genomes parse", () => {
  it("accepts example-dev-news.json from the clayos-genome power", () => {
    const raw: unknown = JSON.parse(readFileSync(fileURLToPath(EXAMPLE_DEV_NEWS_URL), "utf8"));

    const genome = expectOk(raw);

    expect(genome.id).toBe("dev-news-v1");
    expect(genome.parents).toEqual([]);
    expect(genome.blocks.map((block) => block.type)).toEqual(["text", "cards"]);
    expect(genome.blocks.every((block) => block.reads === "news")).toBe(true);
    expect(genome.end).toEqual({ when: "allRead", message: "You're up to date." });
    expect(genome.hypothesis).toBeNull();
  });

  it("accepts the spending-v2 sample from genome-format.md", () => {
    const genome = expectOk(JSON.parse(SPENDING_V2_JSON));

    expect(genome.id).toBe("spending-v2");
    expect(genome.gen).toBe(2);
    expect(genome.parents).toEqual(["spending-v1"]);
    expect(genome.blocks.map((block) => block.type)).toEqual(["form", "text", "list"]);
    expect(genome.blocks[0]?.writes).toBe("expenses");
    expect(genome.blocks[1]?.reads).toBe("expenses");
    expect(genome.end).toBeUndefined();
    expect(genome.locked).toEqual(["blocks.log.props.fields"]);
    expect(genome.hypothesis).toBeNull();
  });

  it("returns a genome equal to the input for both samples", () => {
    const dev: unknown = JSON.parse(readFileSync(fileURLToPath(EXAMPLE_DEV_NEWS_URL), "utf8"));
    const spending: unknown = JSON.parse(SPENDING_V2_JSON);

    expect(expectOk(dev)).toEqual(dev);
    expect(expectOk(spending)).toEqual(spending);
  });
});

describe("the end condition (Requirement 3.6)", () => {
  it("accepts an end with a when and a message", () => {
    const genome = { ...validGenome(), end: { when: "allRead", message: "You're up to date." } };

    expect(expectOk(genome).end).toEqual({ when: "allRead", message: "You're up to date." });
  });

  it("accepts a genome with no end", () => {
    expect(expectOk(validGenome()).end).toBeUndefined();
  });

  it("rejects an end that lacks its message, naming end.message", () => {
    const errors = expectErrors({ ...validGenome(), end: { when: "allRead" } });

    expect(errors.map((error) => error.path)).toEqual(["end.message"]);
  });

  it("rejects an end with an extra field, naming that field", () => {
    const errors = expectErrors({ ...validGenome(), end: { when: "x", message: "y", after: 3 } });

    expect(errors.map((error) => error.path)).toEqual(["end.after"]);
  });
});

describe("the parents list (Requirement 3.7)", () => {
  it.each([
    ["no parents", []],
    ["one parent", ["notes-v1"]],
    ["two parents", ["notes-v1", "tasks-v3"]],
  ])("accepts %s", (_label, parents) => {
    expect(expectOk({ ...validGenome(), gen: 4, parents }).parents).toEqual(parents);
  });

  it("rejects three parents, naming parents", () => {
    const errors = expectErrors({ ...validGenome(), parents: ["a-v1", "b-v1", "c-v1"] });

    expect(errors.map((error) => error.path)).toEqual(["parents"]);
  });
});

describe("reads and writes bindings (Requirement 3.8)", () => {
  it("accepts a collection name as reads, as writes, as both, and as neither", () => {
    const genome = validGenome();
    genome.blocks = [
      { id: "a", type: "list", props: {}, reads: "notes" },
      { id: "b", type: "form", props: {}, writes: "notes" },
      { id: "c", type: "table", props: {}, reads: "notes", writes: "notes" },
      { id: "d", type: "text", props: {} },
    ];

    const blocks = expectOk(genome).blocks;

    expect(blocks.map((block) => block.reads)).toEqual(["notes", undefined, "notes", undefined]);
    expect(blocks.map((block) => block.writes)).toEqual([undefined, "notes", "notes", undefined]);
  });

  it("accepts reads and writes on a custom block", () => {
    const genome = validGenome();
    genome.blocks = [
      { id: "x", type: "custom", piece: "piece-1", props: {}, reads: "notes", writes: "notes" },
    ];

    const block = expectOk(genome).blocks[0];

    expect(block?.reads).toBe("notes");
    expect(block?.writes).toBe("notes");
  });

  it.each([
    ["a number", 5],
    ["a boolean", true],
    ["null", null],
    ["an array of names", ["notes"]],
    ["an object", { name: "notes" }],
    ["an empty string", ""],
  ])("rejects a reads that is %s, naming blocks.0.reads", (_label, reads) => {
    const genome = validGenome();
    Object.assign(firstBlock(genome), { reads });

    const errors = expectErrors(genome);

    expect(errors.map((error) => error.path)).toEqual(["blocks.0.reads"]);
    expect(errors[0]?.message).not.toBe("");
  });

  it.each([
    ["a number", 5],
    ["null", null],
    ["an array of names", ["notes"]],
  ])("rejects a writes that is %s, naming blocks.0.writes", (_label, writes) => {
    const genome = validGenome();
    genome.blocks = [{ id: "f", type: "form", props: {} }];
    Object.assign(firstBlock(genome), { writes });

    const errors = expectErrors(genome);

    expect(errors.map((error) => error.path)).toEqual(["blocks.0.writes"]);
  });
});

describe("the hypothesis (Requirement 3.12)", () => {
  it("accepts null", () => {
    expect(expectOk({ ...validGenome(), hypothesis: null }).hypothesis).toBeNull();
  });

  it("accepts a one-sentence string and keeps it unchanged", () => {
    const hypothesis = "Showing the total first answers the question in 1 glance instead of 3 scrolls";

    expect(expectOk({ ...validGenome(), hypothesis }).hypothesis).toBe(hypothesis);
  });

  it("accepts an empty string", () => {
    expect(expectOk({ ...validGenome(), hypothesis: "" }).hypothesis).toBe("");
  });

  it.each([
    ["a number", 42],
    ["a boolean", false],
    ["an object", {}],
  ])("rejects %s, naming hypothesis", (_label, hypothesis) => {
    const errors = expectErrors({ ...validGenome(), hypothesis });

    expect(errors.map((error) => error.path)).toEqual(["hypothesis"]);
  });

  it("rejects a genome that leaves hypothesis out, because null is how a genome says it has none", () => {
    const genome = validGenome();
    delete genome.hypothesis;

    expect(expectErrors(genome).map((error) => error.path)).toEqual(["hypothesis"]);
  });
});

describe("a genome with several faults (Requirement 3.9)", () => {
  /** Eight faults at eight different paths, each of a different kind. */
  function faultyGenome(): Json {
    return {
      ...validGenome(),
      gen: 0,
      born: "last Tuesday",
      hypothesis: 42,
      mood: "curious",
      end: { when: "allRead" },
      blocks: [
        { id: "a", type: "gizmo", props: {} },
        { id: "b", type: "list", props: {}, piece: "piece-1" },
        { id: "c", type: "custom", props: {} },
      ],
    };
  }

  const FAILING_PATHS = [
    "gen",
    "born",
    "hypothesis",
    "mood",
    "end.message",
    "blocks.0.type",
    "blocks.1.piece",
    "blocks.2.piece",
  ];

  it("returns every failing path, not only the first", () => {
    const errors = expectErrors(faultyGenome());

    expect(errors.map((error) => error.path).sort()).toEqual([...FAILING_PATHS].sort());
  });

  it("gives each failing path a non-empty reason, and names each path once", () => {
    const errors = expectErrors(faultyGenome());

    for (const error of errors) {
      expect(error.message.trim()).not.toBe("");
    }
    expect(new Set(errors.map((error) => error.path)).size).toBe(errors.length);
  });

  it("names the unknown field and the allowed block types in the reasons", () => {
    const byPath = new Map(expectErrors(faultyGenome()).map((error) => [error.path, error.message]));

    expect(byPath.get("mood")).toContain("mood");
    expect(byPath.get("blocks.1.piece")).toContain("piece");
    for (const type of ["list", "custom", "text"]) {
      expect(byPath.get("blocks.0.type")).toContain(type);
    }
  });

  it("does not mutate the input it rejects", () => {
    const input = faultyGenome();
    const before = structuredClone(input);

    parseAppGenome(input);

    expect(input).toEqual(before);
  });
});

describe("parseAppGenome never throws", () => {
  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a string", "x"],
    ["a number", 42],
    ["an array", []],
  ])("rejects %s with one error at the root", (_label, input) => {
    expect(ROOT_PATH).toBe("(root)");

    const result = parseAppGenome(input);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.path).toBe(ROOT_PATH);
    expect(result.errors[0]?.message.trim()).not.toBe("");
  });

  it("returns a root error for an object whose getter throws", () => {
    const hostile = Object.defineProperty({}, "format", {
      enumerable: true,
      get() {
        throw new Error("boom");
      },
    });

    const result = parseAppGenome(hostile);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.path).toBe(ROOT_PATH);
    expect(result.errors[0]?.message).toContain("boom");
  });
});

// Clock block rules (Requirements 6.1, 6.3, 6.6).
describe("parseAppGenome clock block", () => {
  const clockGenome = (props: Json): Json => {
    const genome = validGenome();
    genome.blocks = [{ id: "all", type: "clock", props }];
    return genome;
  };
  it("accepts a clock with zones and matching labels", () => {
    const result = parseAppGenome(clockGenome({ zones: ["UTC", "Asia/Tokyo"], labels: ["Home", "Tokyo"] }));
    expect(result.ok).toBe(true);
  });
  it("accepts a clock with no zones", () => {
    expect(parseAppGenome(clockGenome({})).ok).toBe(true);
  });
  it("rejects a lower case zone, an unknown zone, an empty list, five zones and mismatched labels", () => {
    const bad: Json[] = [
      { zones: ["america/new_york"] },
      { zones: ["Mars/Olympus"] },
      { zones: [] },
      { zones: ["UTC", "Asia/Tokyo", "Europe/Paris", "America/New_York", "Asia/Dubai"] },
      { zones: ["UTC", "Asia/Tokyo"], labels: ["Only one"] },
    ];
    for (const props of bad) expect(parseAppGenome(clockGenome(props)).ok).toBe(false);
  });
  it("reports the labels path when the label count differs", () => {
    const result = parseAppGenome(clockGenome({ zones: ["UTC"], labels: ["a", "b"] }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.some((e) => e.path.includes("labels"))).toBe(true);
  });
});
