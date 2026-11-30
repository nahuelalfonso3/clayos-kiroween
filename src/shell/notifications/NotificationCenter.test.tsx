// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationCenter } from "./NotificationCenter";
import { dismiss, undo, type ShellNotification } from "./notifications";

const note = (id: string, extra: Partial<ShellNotification> = {}): ShellNotification => ({
  id,
  title: `Title ${id}`,
  reason: `Reason ${id}.`,
  ...extra,
});

function Harness({ initial }: { initial: ShellNotification[] }) {
  const [list, setList] = useState(initial);
  return (
    <NotificationCenter
      notifications={list}
      onDismiss={(id) => setList((l) => dismiss(l, id))}
      onUndo={(id) => setList((l) => undo(l, id))}
    />
  );
}

afterEach(cleanup);

describe("NotificationCenter", () => {
  it("runs Undo and removes the card (8.4, 8.5)", () => {
    const run = vi.fn();
    render(<Harness initial={[note("a", { undo: run })]} />);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Title a")).toBeNull();
  });

  it("reveals the explanation after Why this? (8.6)", () => {
    render(<Harness initial={[note("a", { explanation: "Because clay." })]} />);
    expect(screen.queryByText("Because clay.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Why this?" }));
    expect(screen.getByText("Because clay.")).toBeTruthy();
  });

  it("shows no Undo or Why this? when absent", () => {
    render(<Harness initial={[note("a")]} />);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Why this?" })).toBeNull();
  });

  it("dismisses a card (8.7)", () => {
    render(<Harness initial={[note("a"), note("b")]} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Dismiss" })[0]!);
    expect(screen.queryByText("Title a")).toBeNull();
    expect(screen.getByText("Title b")).toBeTruthy();
  });

  it("shows only the three newest, newest first (8.1, 8.8)", () => {
    const list = ["n4", "n3", "n2", "n1"].map((id) => note(id));
    render(<NotificationCenter notifications={list} onDismiss={() => {}} onUndo={() => {}} />);
    const titles = screen.getAllByText(/^Title /, { selector: "p.font-display" }).map((p) => p.textContent);
    expect(titles).toEqual(["Title n4", "Title n3", "Title n2"]);
  });

  it("announces title and reason in a polite live region (8.9)", () => {
    render(<Harness initial={[note("a")]} />);
    const live = screen.getByRole("status");
    expect(live.getAttribute("aria-live")).toBe("polite");
    expect(live.textContent).toBe("Title a. Reason a.");
  });
});
