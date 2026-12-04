import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { pieceCheck } from "../../core/pieces/check";
import { recordFitsCollection, PieceToHostSchema } from "../../core/pieces";
import type { Piece } from "../../core/pieces/schema";
import type { CollectionSchema, StoreRecord } from "../../core/store/types";
import { UI_LANGUAGES } from "../../i18n";
import { PIECE_CSP, PIECE_SANDBOX, buildPieceFrame } from "./piece-frame";
import {
  INITIAL_PIECE_HOST_STATE,
  pieceHostStep,
  type PieceHostContext,
  type PieceHostEvent,
} from "./piece-host";

const FRAGMENTS = [
  `<div class="a">Hello</div>`,
  `<p>Text</p><button id="b">Go</button>`,
  `<style>.a{color:var(--clay-ink);padding:4px}</style>`,
  `<style>body{background:url(data:image/png;base64,AAAA)}</style>`,
  `<script>clay.onData(function(r){document.body.dataset.n=String(r.length)})</script>`,
  `<script>parent.postMessage({type:"ready"},"*")</script>`,
  `<ul><li>one</li><li>two</li></ul>`,
];

const arbPiece: fc.Arbitrary<Piece> = fc
  .array(fc.constantFrom(...FRAGMENTS), { minLength: 1, maxLength: 5 })
  .map((parts): Piece => ({ format: 1, id: "piece-0", name: "Generated", html: parts.join("") }))
  .filter((piece) => pieceCheck(piece).ok);

const arbTheme = fc.dictionary(
  fc.stringMatching(/^--clay-[a-z0-9]{1,8}$/),
  fc.stringMatching(/^[#a-zA-Z0-9 ,.()%-]{0,20}$/),
  { maxKeys: 6 },
);

const FIELDS = ["amount", "note", "day", "done"];

const arbSchema: fc.Arbitrary<CollectionSchema> = fc.record({
  name: fc.constant("expenses"),
  fields: fc.subarray(FIELDS),
  systemSource: fc.boolean(),
});

const arbContext: fc.Arbitrary<PieceHostContext> = fc
  .record({
    writes: fc.option(fc.constantFrom("expenses", "notes"), { nil: undefined }),
    schema: fc.option(arbSchema, { nil: null }),
  })
  .map(({ writes, schema }) => ({
    block: {
      id: "piece-block",
      type: "custom",
      piece: "piece-0",
      props: {},
      ...(writes ? { writes } : {}),
    } as unknown as PieceHostContext["block"],
    writesSchema: schema,
  }));

const arbRecord: fc.Arbitrary<StoreRecord> = fc
  .record({
    id: fc.string({ minLength: 0, maxLength: 8 }),
    extra: fc.dictionary(fc.constantFrom(...FIELDS, "other"), fc.jsonValue(), { maxKeys: 4 }),
  })
  .map(({ id, extra }) => ({ ...extra, id }));

const arbPutData = fc.oneof(
  arbRecord.map((record) => ({ type: "put", record })),
  fc.record({ type: fc.constant("put"), record: fc.jsonValue() }),
  fc.constant({ type: "put" }),
);

const arbData = fc.oneof(
  fc.jsonValue(),
  arbPutData,
  fc.string({ minLength: 0, maxLength: 140 }).map((id) => ({ type: "delete", id })),
  fc.record({ type: fc.constant("delete") }),
  fc.record({
    type: fc.constant("event"),
    name: fc.constantFrom("taskStarted", "step", "taskFinished", "abandoned", "undo", "search", "bogus"),
    payload: fc.option(fc.jsonValue(), { nil: undefined }),
  }),
  fc.record({ type: fc.constant("resize"), height: fc.oneof(fc.integer({ min: -50, max: 9000 }), fc.double()) }),
  fc.constant({ type: "ready" }),
  fc.constant({ type: "ready", extra: 1 }),
);

const arbRecords = fc.array(arbRecord, { maxLength: 4 });

const arbEvent: fc.Arbitrary<PieceHostEvent> = fc.oneof(
  { weight: 5, arbitrary: fc.record({ kind: fc.constant("message" as const), fromFrame: fc.constant(true), data: arbData }) },
  { weight: 2, arbitrary: fc.record({ kind: fc.constant("message" as const), fromFrame: fc.constant(false), data: arbData }) },
  { weight: 2, arbitrary: arbRecords.map((records): PieceHostEvent => ({ kind: "readsChanged", records })) },
  { weight: 1, arbitrary: fc.constant<PieceHostEvent>({ kind: "load" }) },
);

describe("Piece cage properties", () => {
  // Feature: clayos-extras, Property 3: A custom piece is always caged and can only touch its own writes Collection
  it("builds a caged frame and lets the host act only on the block's writes Collection", () => {
    // **Validates: Requirements 9.9, 9.1, 9.4, 9.5, 9.6, 9.7**
    fc.assert(
      fc.property(
        arbPiece,
        arbTheme,
        fc.constantFrom(...UI_LANGUAGES),
        arbContext,
        fc.array(arbEvent, { maxLength: 25 }),
        (piece, theme, lang, ctx, events) => {
          const frame = buildPieceFrame(piece, theme, lang);
          expect(frame.sandbox).toBe(PIECE_SANDBOX);
          expect(frame.sandbox).toBe("allow-scripts allow-popups");
          expect(Object.keys(frame).sort()).toEqual(["referrerPolicy", "sandbox", "srcdoc", "title"]);
          const cspMeta = `<meta http-equiv="Content-Security-Policy" content="${PIECE_CSP}">`;
          expect(frame.srcdoc).toContain(`<meta charset="utf-8">${cspMeta}`);
          expect(frame.srcdoc.split("Content-Security-Policy").length).toBe(2);

          const writes = ctx.block.writes;
          let state = INITIAL_PIECE_HOST_STATE;
          let latestReads: readonly StoreRecord[] = [];
          for (const event of events) {
            const wasDead = state.dead;
            const step = pieceHostStep(state, event, ctx);
            if (event.kind === "readsChanged" && !wasDead) latestReads = event.records;
            if (wasDead) expect(step.effects).toEqual([]);

            for (const effect of step.effects) {
              if (effect.kind === "put") {
                expect(wasDead).toBe(false);
                expect(writes).toBeDefined();
                expect(effect.collection).toBe(writes);
                expect(event.kind === "message" && event.fromFrame).toBe(true);
                const parsed = PieceToHostSchema.safeParse((event as { data: unknown }).data);
                expect(parsed.success && parsed.data.type === "put").toBe(true);
                expect(ctx.writesSchema).not.toBeNull();
                expect(recordFitsCollection(effect.record, ctx.writesSchema as CollectionSchema)).toBe(true);
              } else if (effect.kind === "remove") {
                expect(wasDead).toBe(false);
                expect(writes).toBeDefined();
                expect(effect.collection).toBe(writes);
                expect(ctx.writesSchema).not.toBeNull();
                expect(ctx.writesSchema?.systemSource).toBe(false);
                expect(event.kind === "message" && event.fromFrame).toBe(true);
                const parsed = PieceToHostSchema.safeParse((event as { data: unknown }).data);
                expect(parsed.success && parsed.data.type === "delete").toBe(true);
              } else if (effect.kind === "post") {
                expect(effect.message.type === "data" || effect.message.type === "theme").toBe(true);
                if (effect.message.type === "data") {
                  expect(effect.message.records).toEqual(latestReads);
                }
              }
            }
            state = step.state;
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
