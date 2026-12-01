import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, SettingsRecordSchema, loadSettings } from "./mode";

describe("loadSettings", () => {
  it("gives focused with no overrides when there is no record", () => {
    expect(loadSettings([])).toEqual({ systemMode: "focused", appModes: {} });
    expect(loadSettings([{ id: "other" }, 42, null])).toEqual(DEFAULT_SETTINGS);
  });

  it("gives focused with no overrides for a corrupt record", () => {
    expect(loadSettings([{ id: "settings", systemMode: "chaos", appModes: {} }])).toEqual({
      systemMode: "focused",
      appModes: {},
    });
    expect(loadSettings([{ id: "settings", systemMode: "free" }])).toEqual(DEFAULT_SETTINGS);
  });

  it("reads a valid record", () => {
    const settings = loadSettings([{ id: "settings", systemMode: "free", appModes: { spending: "focused" } }]);
    expect(settings).toEqual({ systemMode: "free", appModes: { spending: "focused" } });
  });
});

describe("SettingsRecordSchema", () => {
  it("rejects a record with an extra field", () => {
    const ok = { id: "settings", systemMode: "focused", appModes: {} };
    expect(SettingsRecordSchema.safeParse(ok).success).toBe(true);
    expect(SettingsRecordSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
  });
});
