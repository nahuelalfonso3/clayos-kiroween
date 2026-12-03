import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe(".env.example", () => {
  it("lists BLOB_READ_WRITE_TOKEN with no value", () => {
    const text = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
    const line = text.split("\n").find((l) => l.startsWith("BLOB_READ_WRITE_TOKEN"));
    expect(line).toBeDefined();
    expect(line!.trim()).toBe("BLOB_READ_WRITE_TOKEN=");
  });
});
