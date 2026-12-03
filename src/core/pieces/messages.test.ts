import { describe, expect, it } from "vitest";
import { HostToPieceSchema, PieceToHostSchema } from "./messages";

const ok = (m: unknown) => PieceToHostSchema.safeParse(m).success;

describe("PieceToHostSchema (Requirement 9.5)", () => {
  it("accepts the five message kinds", () => {
    expect(ok({ type: "ready" })).toBe(true);
    expect(ok({ type: "put", record: { id: "1", a: 2 } })).toBe(true);
    expect(ok({ type: "delete", id: "1" })).toBe(true);
    expect(ok({ type: "event", name: "step" })).toBe(true);
    expect(ok({ type: "event", name: "step", payload: { n: 1 } })).toBe(true);
    expect(ok({ type: "resize", height: 120 })).toBe(true);
  });

  it("rejects unknown types, names and extra keys", () => {
    expect(ok({ type: "eval" })).toBe(false);
    expect(ok({ type: "event", name: "boom" })).toBe(false);
    expect(ok({ type: "ready", extra: 1 })).toBe(false);
    expect(ok({ type: "delete", id: "1", x: 1 })).toBe(false);
    expect(ok("ready")).toBe(false);
    expect(ok(null)).toBe(false);
  });

  it("rejects out-of-range or malformed fields", () => {
    expect(ok({ type: "resize", height: 4001 })).toBe(false);
    expect(ok({ type: "resize", height: -1 })).toBe(false);
    expect(ok({ type: "resize", height: 1.5 })).toBe(false);
    expect(ok({ type: "delete", id: "" })).toBe(false);
    expect(ok({ type: "delete", id: "x".repeat(129) })).toBe(false);
    expect(ok({ type: "put", record: { name: "no id" } })).toBe(false);
  });
});

describe("HostToPieceSchema (Requirement 9.7)", () => {
  it("accepts data and theme, rejects anything else", () => {
    expect(HostToPieceSchema.safeParse({ type: "data", records: [{ id: "1" }] }).success).toBe(true);
    expect(HostToPieceSchema.safeParse({ type: "theme", vars: { "--a": "b" } }).success).toBe(true);
    expect(HostToPieceSchema.safeParse({ type: "run", code: "1" }).success).toBe(false);
    expect(HostToPieceSchema.safeParse({ type: "theme", vars: {}, extra: 1 }).success).toBe(false);
  });
});
