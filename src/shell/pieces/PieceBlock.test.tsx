// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createInMemoryStore, DEMO_PROFILE_ID } from "../../core/store";
import { PASSING_PIECE } from "../../core/pieces/testing";
import type { ShellNotification } from "../notifications/notifications";
import { PieceBlock } from "./PieceBlock";
import { PIECES_COLLECTION } from "./use-piece-store";

const PROFILE = DEMO_PROFILE_ID;
const block = { id: "b", type: "custom", piece: PASSING_PIECE.id, props: {} } as never;

async function setup() {
  const { store } = createInMemoryStore();
  store.defineCollection(PROFILE, { name: PIECES_COLLECTION, fields: ["name", "html", "format"], systemSource: false });
  await store.put(PROFILE, PIECES_COLLECTION, { ...PASSING_PIECE });
  const emit = vi.fn();
  const notify = vi.fn<(n: ShellNotification) => void>();
  const utils = render(
    <PieceBlock block={block} piece={PASSING_PIECE} store={store} profileId={PROFILE} emit={emit} notify={notify} />,
  );
  return { store, emit, notify, ...utils };
}

afterEach(cleanup);

describe("PieceBlock (Requirements 9.2, 9.4, 9.6, 9.8)", () => {
  it("renders an iframe with only sandbox, srcdoc, title and referrerpolicy", async () => {
    const { container } = await setup();
    const frame = container.querySelector("iframe")!;
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-popups");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(frame.getAttribute("title")).toBe(PASSING_PIECE.name);
    expect(frame.getAttribute("srcdoc")).toContain(PASSING_PIECE.html.slice(0, 20));
    const extra = frame.getAttributeNames().filter((n) => !["sandbox", "srcdoc", "title", "referrerpolicy", "style"].includes(n));
    expect(extra).toEqual([]);
  });

  it("ignores a message whose source is not the frame", async () => {
    const { emit } = await setup();
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", { data: { type: "event", name: "taskStarted" }, source: window }),
      );
    });
    expect(emit).not.toHaveBeenCalled();
  });

  it("Remove shows the still-growing line and Undo brings the piece back", async () => {
    const { store, notify } = await setup();
    fireEvent.click(screen.getByText("Remove this piece"));
    expect(await screen.findByText("This piece is still growing.")).toBeTruthy();
    await waitFor(() => expect(notify).toHaveBeenCalled());
    expect(await store.read(PROFILE, PIECES_COLLECTION)).toEqual([]);
    const note = notify.mock.calls[0]![0];
    expect(note.title).toBe("A written piece was removed");
    await act(async () => {
      note.undo?.();
    });
    await waitFor(async () => expect(await store.read(PROFILE, PIECES_COLLECTION)).toHaveLength(1));
  });
});
