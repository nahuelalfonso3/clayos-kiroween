// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createInMemoryStore, DEMO_PROFILE_ID, StoreError, type DataStore } from "../../core/store";
import { fixedClock } from "../../core/time/clock";
import { createRandom } from "../../core/time/random";
import type { FitnessMode } from "../../core/evolution/types";
import { GenomeRenderer, type SinkEvent } from "./GenomeRenderer";

const PROFILE = DEMO_PROFILE_ID;
const INSTANT = new Date(2025, 0, 10, 12);

type BlockInput = Record<string, unknown>;

function genome(blocks: BlockInput[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: 1,
    id: "test-v1",
    species: "test",
    gen: 1,
    parents: [],
    born: "2025-01-10T09:00:00Z",
    request: "test",
    purpose: "test",
    environments: ["any"],
    blocks,
    locked: [],
    hypothesis: null,
    ...extra,
  };
}

const cardsBlock = (props: Record<string, unknown> = {}, id = "c"): BlockInput => ({
  id,
  type: "cards",
  props,
  reads: "stories",
});
const textBlock = (id: string): BlockInput => ({ id, type: "text", props: { template: "Hello" } });

function newStore(): DataStore {
  const { store } = createInMemoryStore();
  store.defineCollection(PROFILE, { name: "stories", fields: ["title"], systemSource: false });
  return store;
}

const story = (n: number) => ({ id: `s${n}`, title: `story ${n}` });

interface Options {
  store?: DataStore;
  sink?: (event: SinkEvent) => void;
}

function renderGenome(input: unknown, options: Options = {}) {
  const store = options.store ?? newStore();
  const sink = options.sink ?? vi.fn();
  const element = (value: unknown) => (
    <GenomeRenderer
      input={value}
      store={store}
      profileId={PROFILE}
      clock={fixedClock(INSTANT)}
      random={createRandom(1)}
      sink={sink}
    />
  );
  const utils = render(element(input));
  return { ...utils, store, sink, rerenderWith: (value: unknown) => utils.rerender(element(value)) };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("GenomeRenderer reads and subscriptions", () => {
  it("draws loading until the first read settles, then the records (20.2)", async () => {
    const store = newStore();
    await store.put(PROFILE, "stories", story(1));
    renderGenome(genome([cardsBlock()]), { store });
    expect(screen.getByLabelText("Loading")).toBeTruthy();
    expect(await screen.findByText("story 1")).toBeTruthy();
    expect(screen.queryByLabelText("Loading")).toBeNull();
  });

  it("reads again when the collection changes (20.3)", async () => {
    const store = newStore();
    renderGenome(genome([cardsBlock()]), { store });
    expect(await screen.findByText(/No cards yet/)).toBeTruthy();
    await act(async () => {
      await store.put(PROFILE, "stories", story(2));
    });
    expect(await screen.findByText("story 2")).toBeTruthy();
  });

  it("unsubscribes every subscription on unmount (20.4)", async () => {
    const real = newStore();
    const unsubscribed = vi.fn();
    const subscribed = vi.fn();
    const store: DataStore = {
      listCollections: (p) => real.listCollections(p),
      defineCollection: (p, s) => real.defineCollection(p, s),
      read: (p, c) => real.read(p, c),
      put: (p, c, r) => real.put(p, c, r),
      remove: (p, c, id) => real.remove(p, c, id),
      subscribe: (p, c, l) => {
        subscribed();
        const off = real.subscribe(p, c, l);
        return () => {
          unsubscribed();
          off();
        };
      },
    };
    const { unmount } = renderGenome(genome([cardsBlock({}, "a"), cardsBlock({}, "b")]), { store });
    await waitFor(() => expect(subscribed).toHaveBeenCalledTimes(2));
    expect(unsubscribed).not.toHaveBeenCalled();
    unmount();
    expect(unsubscribed).toHaveBeenCalledTimes(2);
  });
});

describe("GenomeRenderer layout", () => {
  it("spaces blocks 16px apart (gap-4)", () => {
    const { container } = renderGenome(genome([textBlock("a"), textBlock("b")]));
    expect(container.querySelector("[data-genome-body]")?.className).toContain("gap-4");
  });
});
describe("GenomeRenderer writes", () => {
  it("applies a put to the writes collection and reports the outcome (20.5)", async () => {
    const store = newStore();
    const form: BlockInput = {
      id: "f",
      type: "form",
      props: { fields: [{ name: "title", kind: "text", placeholder: "Title" }] },
      writes: "stories",
    };
    renderGenome(genome([form]), { store });
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "written" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    // The piece shows "Saved." only after the renderer reports an ok outcome.
    expect(await screen.findByText("Saved.")).toBeTruthy();
    const records = await store.read(PROFILE, "stories");
    expect(records.map((r) => r["title"])).toEqual(["written"]);
  });
});

describe("GenomeRenderer errors and retry", () => {
  function failingStore(real: DataStore, failures: { reads: number }) {
    const read = vi.fn((p: string, c: string) => {
      if (failures.reads > 0) {
        failures.reads -= 1;
        return Promise.reject(new StoreError("storage_failed", "boom"));
      }
      return real.read(p, c);
    });
    const store: DataStore = {
      listCollections: (p) => real.listCollections(p),
      defineCollection: (p, s) => real.defineCollection(p, s),
      read,
      put: (p, c, r) => real.put(p, c, r),
      remove: (p, c, id) => real.remove(p, c, id),
      subscribe: (p, c, l) => real.subscribe(p, c, l),
    };
    return { store, read };
  }

  it("draws error for a rejected read and Retry repeats it (20.6, 20.7)", async () => {
    const real = newStore();
    await real.put(PROFILE, "stories", story(3));
    const { store, read } = failingStore(real, { reads: 1 });
    renderGenome(genome([cardsBlock()]), { store });
    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(read).toHaveBeenCalledTimes(1);
    fireEvent.click(retry);
    expect(await screen.findByText("story 3")).toBeTruthy();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("limits the error to the block that failed (20.6)", async () => {
    const real = newStore();
    const { store } = failingStore(real, { reads: 1 });
    renderGenome(genome([cardsBlock({}, "a"), textBlock("b")]), { store });
    await screen.findByRole("button", { name: "Retry" });
    expect(screen.getAllByRole("button", { name: "Retry" })).toHaveLength(1);
    expect(screen.getByText("Hello")).toBeTruthy();
  });
});

describe("GenomeRenderer end condition", () => {
  const withEnd = (when: string) =>
    genome([cardsBlock({ markAsRead: true })], { end: { when, message: "You're up to date." } });

  async function markAllRead(count: number) {
    await screen.findByText("story 0");
    for (let i = 0; i < count; i += 1) {
      const buttons = screen.getAllByRole("button", { name: "Mark as read" });
      fireEvent.click(buttons[0] as HTMLElement);
    }
  }

  async function seeded() {
    const store = newStore();
    await store.put(PROFILE, "stories", { id: "s0", title: "story 0" });
    await store.put(PROFILE, "stories", { id: "s1", title: "story 1" });
    return store;
  }

  it("shows the end message and draws blocks ended when allRead is reported (20.8)", async () => {
    renderGenome(withEnd("allRead"), { store: await seeded() });
    await markAllRead(2);
    expect((await screen.findAllByText("You're up to date.")).length).toBeGreaterThan(0);
    expect(screen.getByRole("status").textContent).toBe("You're up to date.");
    expect(screen.queryByText("story 0")).toBeNull();
  });

  it("keeps running when end.when is a value no piece reports (20.9)", async () => {
    renderGenome(withEnd("never-reported"), { store: await seeded() });
    await markAllRead(2);
    expect(screen.queryByText("You're up to date.")).toBeNull();
    expect(screen.getByText("story 0")).toBeTruthy();
  });
});

describe("GenomeRenderer mode (12.4, 12.5)", () => {
  const input = genome([cardsBlock({ markAsRead: true })], { end: { when: "allRead", message: "You're up to date." } });
  async function seeded() {
    const store = newStore();
    await store.put(PROFILE, "stories", { id: "s0", title: "story 0" });
    return store;
  }
  function mount(store: DataStore, mode: FitnessMode, sink: (e: SinkEvent) => void) {
    const element = (m: FitnessMode) => (
      <GenomeRenderer
        input={input}
        store={store}
        profileId={PROFILE}
        clock={fixedClock(INSTANT)}
        random={createRandom(1)}
        sink={sink}
        mode={m}
      />
    );
    const utils = render(element(mode));
    return { setMode: (m: FitnessMode) => utils.rerender(element(m)) };
  }
  async function markRead() {
    await screen.findByText("story 0");
    fireEvent.click(screen.getByRole("button", { name: "Mark as read" }));
  }

  it("free: reaching allRead stays ready with no End_Message and the sink still gets taskFinished", async () => {
    const sink = vi.fn();
    mount(await seeded(), "free", sink);
    await markRead();
    await waitFor(() => expect(sink.mock.calls.some(([e]) => (e as SinkEvent).type === "taskFinished")).toBe(true));
    expect(screen.queryByText("You're up to date.")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("focused: the End_Message is drawn", async () => {
    mount(await seeded(), "focused", vi.fn());
    await markRead();
    expect(await screen.findByRole("status")).toBeTruthy();
    expect(screen.getAllByText("You're up to date.").length).toBeGreaterThan(0);
  });

  it("switching free to focused draws the End_Message on the next render", async () => {
    const view = mount(await seeded(), "free", vi.fn());
    await markRead();
    await waitFor(() => expect(screen.queryByText("story 0")).not.toBeNull());
    expect(screen.queryByRole("status")).toBeNull();
    view.setMode("focused");
    expect((await screen.findByRole("status")).textContent).toBe("You're up to date.");
  });
});

describe("GenomeRenderer placeholders and invalid input", () => {
  it("shows the still-growing line for a custom block (20.10)", () => {
    renderGenome(genome([{ id: "x", type: "custom", piece: "gen-1", props: {} }]));
    expect(screen.getByText("This piece is still growing.")).toBeTruthy();
  });

  it("shows the still-forming line and no block for an invalid genome (20.13)", () => {
    const { container } = renderGenome({ format: 1, nope: true });
    expect(screen.getByText(/This app is still forming\./)).toBeTruthy();
    expect(container.querySelector("[data-block-id]")).toBeNull();
  });
});

describe("GenomeRenderer events", () => {
  it("delivers a kit event with the genome id, block id and clock instant (20.11)", async () => {
    const sink = vi.fn();
    const store = newStore();
    await store.put(PROFILE, "stories", story(0));
    renderGenome(genome([cardsBlock({ markAsRead: true }, "news-cards")]), { store, sink });
    fireEvent.click(await screen.findByRole("button", { name: "Mark as read" }));
    expect(sink).toHaveBeenCalled();
    const event = sink.mock.calls[0]?.[0] as SinkEvent;
    expect(event.genomeId).toBe("test-v1");
    expect(event.blockId).toBe("news-cards");
    expect(event.at.getTime()).toBe(INSTANT.getTime());
    expect(["taskStarted", "step", "taskFinished"]).toContain(event.type);
  });

  describe("scrolling", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    it("delivers one step per scroll gesture, ending after 300 ms of quiet (20.12)", () => {
      const sink = vi.fn();
      const { container } = renderGenome(genome([textBlock("first"), textBlock("second")]), { sink });
      const body = container.querySelector("[data-genome-body]") as HTMLElement;
      const steps = () => sink.mock.calls.filter(([e]) => (e as SinkEvent).type === "step");

      fireEvent.scroll(body);
      act(() => void vi.advanceTimersByTime(200));
      fireEvent.scroll(body);
      act(() => void vi.advanceTimersByTime(200));
      fireEvent.scroll(body);
      expect(steps()).toHaveLength(0);
      act(() => void vi.advanceTimersByTime(300));
      expect(steps()).toHaveLength(1);
      expect((steps()[0]?.[0] as SinkEvent).blockId).toBe("first");
      expect((steps()[0]?.[0] as SinkEvent).genomeId).toBe("test-v1");

      fireEvent.scroll(body);
      act(() => void vi.advanceTimersByTime(300));
      expect(steps()).toHaveLength(2);
    });
  });
});

describe("GenomeRenderer streaming", () => {
  it("keeps earlier blocks mounted and in place when blocks are appended (21.1, 21.2)", () => {
    const { container, rerenderWith } = renderGenome(genome([textBlock("a")]));
    const first = container.querySelector('[data-block-id="a"]');
    expect(first).not.toBeNull();

    rerenderWith(genome([textBlock("a"), textBlock("b")]));
    rerenderWith(genome([textBlock("a"), textBlock("b"), textBlock("c")]));

    const ids = Array.from(container.querySelectorAll("[data-block-id]")).map((el) => el.getAttribute("data-block-id"));
    expect(ids).toEqual(["a", "b", "c"]);
    expect(container.querySelector('[data-block-id="a"]')).toBe(first);
    expect(first?.parentElement?.firstElementChild).toBe(first);
  });
});
describe("GenomeRenderer clock block (15.2)", () => {
  const clockBlock: BlockInput = {
    id: "clk",
    type: "clock",
    props: { zones: ["America/Montevideo"], labels: ["Montevideo"] },
  };

  function mountClock(visible: boolean) {
    const store = newStore();
    const element = (v: boolean) => (
      <GenomeRenderer
        input={genome([clockBlock])}
        store={store}
        profileId={PROFILE}
        clock={fixedClock(new Date("2026-01-14T12:00:00Z"))}
        random={createRandom(1)}
        sink={vi.fn()}
        visible={v}
      />
    );
    const utils = render(element(visible));
    return { setVisible: (v: boolean) => utils.rerender(element(v)) };
  }

  it("renders a clock block with the locale's formatting", () => {
    mountClock(true);
    expect(screen.getByLabelText("Montevideo: 9:00")).toBeTruthy();
  });

  it("passes visible to the piece: nothing is drawn from the clock while hidden, and it catches up when shown", () => {
    const view = mountClock(false);
    expect(screen.getByLabelText("Montevideo: 9:00")).toBeTruthy();
    view.setVisible(true);
    expect(screen.getByLabelText("Montevideo: 9:00")).toBeTruthy();
  });
});

describe("look props in the renderer (22.1)", () => {
  it("draws a block title above the block, and none without one", () => {
    const { container } = renderGenome(genome([{ ...textBlock("a"), props: { template: "Hi", title: "Pages read" } }, textBlock("b")]));
    const titles = container.querySelectorAll("[data-block-title]");
    expect(titles.length).toBe(1);
    expect(titles[0]?.textContent).toBe("Pages read");
  });
});
