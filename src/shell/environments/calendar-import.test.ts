// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { calendar } from "../../core/environments/testing/ics-fixtures";
import type { ShellNotification } from "../notifications/notifications";
import { importCalendarFile, removeCalendar } from "./calendar-import";
import { harness, t, type Harness } from "./test-harness";

// Requirements 2.2, 2.3, 2.8, 2.9, 2.10, 2.13.
const NOW = "2026-10-01T12:00:00.000Z";
const TWO_CLASSES = calendar(
  ["SUMMARY:Class", "DTSTART:20261019T070000Z", "DTEND:20261019T080000Z"],
  ["SUMMARY:Lecture", "DTSTART:20261020T070000Z", "DTEND:20261020T080000Z"],
);
const NO_STUDY = calendar(["SUMMARY:Dentist", "DTSTART:20261019T070000Z", "DTEND:20261019T080000Z"]);

function fakeFile(text: string, size = text.length): { file: File; read: ReturnType<typeof vi.fn> } {
  const read = vi.fn(async () => text);
  return { file: { size, text: read } as unknown as File, read };
}
function deps(h: Harness) {
  return { host: h.host, clock: { now: () => new Date(NOW) }, timeZone: "UTC", t, notify: (n: ShellNotification) => void h.notes.push(n) };
}
async function blockIds(h: Harness): Promise<string[]> {
  return (await h.store.read("demo", "study-blocks")).map((r) => r.id).sort();
}

afterEach(() => vi.unstubAllGlobals());

describe("calendar import", () => {
  it("a file over 1 048 576 bytes posts the too-large Notification and leaves the stored blocks", async () => {
    const h = harness({ now: NOW });
    await importCalendarFile(fakeFile(TWO_CLASSES).file, deps(h));
    await h.host.settled();
    const before = await blockIds(h);
    const big = fakeFile("x", 1_048_577);
    await importCalendarFile(big.file, deps(h));
    expect(big.read).not.toHaveBeenCalled();
    expect(h.notes.at(-1)!.title).toBe(t("calendar.too-large.title"));
    expect(await blockIds(h)).toEqual(before);
  });

  it("a non-calendar posts the unreadable Notification", async () => {
    const h = harness({ now: NOW });
    await importCalendarFile(fakeFile("just some text").file, deps(h));
    expect(h.notes.at(-1)!.title).toBe(t("calendar.unreadable.title"));
    expect(await blockIds(h)).toEqual([]);
  });

  it("a file that cannot be read posts the unreadable Notification", async () => {
    const h = harness({ now: NOW });
    const file = { size: 10, text: () => Promise.reject(new Error("no")) } as unknown as File;
    await importCalendarFile(file, deps(h));
    expect(h.notes.at(-1)!.title).toBe(t("calendar.unreadable.title"));
  });

  it("two classes store two block records and post found 2", async () => {
    const h = harness({ now: NOW });
    await importCalendarFile(fakeFile(TWO_CLASSES).file, deps(h));
    await h.host.settled();
    expect((await blockIds(h)).filter((id) => id.startsWith("block-"))).toEqual(["block-0001", "block-0002"]);
    expect(h.notes.at(-1)!.reason).toContain("found 2");
  });

  it("a fixture with no Study_Word posts three words", async () => {
    const h = harness({ now: NOW });
    await importCalendarFile(fakeFile(NO_STUDY).file, deps(h));
    expect(h.notes.at(-1)!.reason).toBe(t("calendar.imported-none.reason", { w1: "study", w2: "class", w3: "lecture" }));
  });

  it("removeCalendar deletes every block record", async () => {
    const h = harness({ now: NOW });
    await importCalendarFile(fakeFile(TWO_CLASSES).file, deps(h));
    await h.host.settled();
    await removeCalendar({ host: h.host });
    await h.host.settled();
    expect(await blockIds(h)).toEqual([]);
  });

  it("never calls fetch", async () => {
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    const h = harness({ now: NOW });
    await importCalendarFile(fakeFile(TWO_CLASSES).file, deps(h));
    await removeCalendar({ host: h.host });
    expect(spy).not.toHaveBeenCalled();
  });
});
