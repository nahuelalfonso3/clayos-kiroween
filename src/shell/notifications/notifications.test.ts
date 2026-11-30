import { describe, expect, it, vi } from "vitest";
import { add, dismiss, undo, visible, type ShellNotification } from "./notifications";

const n = (id: string, extra: Partial<ShellNotification> = {}): ShellNotification => ({
  id,
  title: `Title ${id}`,
  reason: `Reason ${id}`,
  ...extra,
});

describe("notifications (Requirements 8.1, 8.4, 8.7, 8.8)", () => {
  it("puts the newest first", () => {
    const list = add(add([], n("a")), n("b"));
    expect(list.map((x) => x.id)).toEqual(["b", "a"]);
  });

  it("shows at most the three newest", () => {
    const list = ["a", "b", "c", "d"].reduce<ShellNotification[]>((l, id) => add(l, n(id)), []);
    expect(visible(list).map((x) => x.id)).toEqual(["d", "c", "b"]);
  });

  it("dismisses by id and ignores unknown ids", () => {
    const list = [n("b"), n("a")];
    expect(dismiss(list, "b").map((x) => x.id)).toEqual(["a"]);
    expect(dismiss(list, "zzz")).toHaveLength(2);
  });

  it("undo runs the action and removes the notification", () => {
    const action = vi.fn();
    const list = [n("b", { undo: action }), n("a")];
    const next = undo(list, "b");
    expect(action).toHaveBeenCalledTimes(1);
    expect(next.map((x) => x.id)).toEqual(["a"]);
  });

  it("undo without an action leaves the list unchanged", () => {
    const list = [n("a")];
    expect(undo(list, "a")).toHaveLength(1);
  });
});
