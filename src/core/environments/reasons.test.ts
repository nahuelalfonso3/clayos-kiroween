import { describe, expect, it } from "vitest";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { isOneSentence, switchReason, switchReasonKey, switchTitle } from "./reasons";
import type { EnvironmentSwitch } from "./types";

const t = createTranslator(en as Parameters<typeof createTranslator>[0]);

const sw = (over: Partial<EnvironmentSwitch>): EnvironmentSwitch => ({
  id: "sw-1",
  from: "everyday",
  to: "study",
  cause: "calendar",
  values: { at: "2026-11-24T10:00:00.000Z" },
  undo: { since: "2026-11-24T08:00:00.000Z", pin: null },
  ...over,
});

describe("switch reasons", () => {
  it("quotes the end of the study block in the device zone", () => {
    const s = sw({ values: { at: "2026-11-24T10:00:00.000Z", until: "2026-11-24T17:00:00.000Z" } });
    expect(switchReason(s, t, "Europe/Madrid")).toBe("Study block in your calendar until 18:00.");
  });

  it("quotes the time for a clock-night switch", () => {
    const s = sw({ to: "night", cause: "clock-night", values: { at: "2026-11-24T20:00:00.000Z" } });
    expect(switchReason(s, t, "Europe/Madrid")).toContain("21:00");
  });

  it("builds the catalog key from cause and new Environment", () => {
    expect(switchReasonKey(sw({ cause: "pin", to: "morning" }))).toBe("environment.reason.pin.morning");
  });

  it("names the new Environment in the title", () => {
    expect(switchTitle(sw({}), t)).toBe("Switched to your Study environment");
  });
});

describe("isOneSentence", () => {
  it("accepts one sentence", () => {
    expect(isOneSentence("It's 7:00, so your morning apps come first.")).toBe(true);
    expect(isOneSentence("Rated 7.5 today.")).toBe(true);
  });

  it("rejects empty, two sentences, line breaks and a bare key", () => {
    expect(isOneSentence("")).toBe(false);
    expect(isOneSentence("Two. Sentences.")).toBe(false);
    expect(isOneSentence("One line.\nAnother.")).toBe(false);
    expect(isOneSentence("environment.reason.pin.study")).toBe(false);
  });
});

describe("switchReason without Featured_Apps", () => {
  it("does not mention apps when the Environment features none", () => {
    const s = sw({ to: "night", cause: "clock-night", values: { at: "2026-11-24T20:00:00.000Z" } });
    const text = switchReason(s, t, "Europe/Madrid", false);
    expect(text).toContain("21:00");
    expect(text).not.toMatch(/apps?\b/i);
    expect(isOneSentence(text)).toBe(true);
    expect(switchReason(s, t, "Europe/Madrid")).toMatch(/apps/);
  });
});
