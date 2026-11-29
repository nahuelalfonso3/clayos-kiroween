import { describe, expect, it, vi } from "vitest";
import { createListenerRegistry } from "./listeners";

// Unit tests for the listener registry (Requirements 11.15, 11.18, 11.19).

describe("createListenerRegistry", () => {
  it("calls a subscribed listener with the collection name", () => {
    const registry = createListenerRegistry();
    const listener = vi.fn();
    registry.subscribe("demo", "expenses", listener);

    registry.notify("demo", "expenses");

    expect(listener).toHaveBeenCalledExactlyOnceWith("expenses");
  });

  it("calls listeners in registration order", () => {
    const registry = createListenerRegistry();
    const calls: string[] = [];
    registry.subscribe("p", "c", () => calls.push("first"));
    registry.subscribe("p", "c", () => calls.push("second"));
    registry.subscribe("p", "c", () => calls.push("third"));

    registry.notify("p", "c");

    expect(calls).toEqual(["first", "second", "third"]);
  });

  it("notifies only the exact (profile, collection) pair", () => {
    const registry = createListenerRegistry();
    const target = vi.fn();
    const otherCollection = vi.fn();
    const otherProfile = vi.fn();
    registry.subscribe("p", "c", target);
    registry.subscribe("p", "other", otherCollection);
    registry.subscribe("other", "c", otherProfile);

    registry.notify("p", "c");

    expect(target).toHaveBeenCalledTimes(1);
    expect(otherCollection).not.toHaveBeenCalled();
    expect(otherProfile).not.toHaveBeenCalled();
  });

  it("does not confuse ids that contain ':'", () => {
    const registry = createListenerRegistry();
    const first = vi.fn();
    const second = vi.fn();
    registry.subscribe("a:b", "c", first);
    registry.subscribe("a", "b:c", second);

    registry.notify("a:b", "c");

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  it("does nothing for a pair nobody subscribed to", () => {
    const registry = createListenerRegistry();
    expect(() => registry.notify("p", "c")).not.toThrow();
  });

  describe("unsubscribe", () => {
    it("stops notifications for that listener only", () => {
      const registry = createListenerRegistry();
      const stays = vi.fn();
      const leaves = vi.fn();
      registry.subscribe("p", "c", stays);
      const unsubscribe = registry.subscribe("p", "c", leaves);

      unsubscribe();
      registry.notify("p", "c");

      expect(leaves).not.toHaveBeenCalled();
      expect(stays).toHaveBeenCalledTimes(1);
    });

    it("is idempotent, and a late call does not remove a newer subscription", () => {
      const registry = createListenerRegistry();
      const listener = vi.fn();
      const unsubscribe = registry.subscribe("p", "c", listener);
      unsubscribe();
      unsubscribe();

      registry.subscribe("p", "c", listener);
      unsubscribe();
      registry.notify("p", "c");

      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("still works after every listener of the pair was removed", () => {
      const registry = createListenerRegistry();
      registry.subscribe("p", "c", vi.fn())();
      const listener = vi.fn();
      registry.subscribe("p", "c", listener);

      registry.notify("p", "c");

      expect(listener).toHaveBeenCalledTimes(1);
    });
  });

  describe("the same function subscribed twice", () => {
    it("counts as two subscriptions with independent unsubscribe functions", () => {
      const registry = createListenerRegistry();
      const listener = vi.fn();
      const unsubscribeFirst = registry.subscribe("p", "c", listener);
      registry.subscribe("p", "c", listener);

      registry.notify("p", "c");
      expect(listener).toHaveBeenCalledTimes(2);

      unsubscribeFirst();
      registry.notify("p", "c");
      expect(listener).toHaveBeenCalledTimes(3);
    });
  });

  describe("listener failures", () => {
    it("isolates a throwing listener: the others still run and notify does not throw", () => {
      const registry = createListenerRegistry();
      const before = vi.fn();
      const after = vi.fn();
      registry.subscribe("p", "c", before);
      registry.subscribe("p", "c", () => {
        throw new Error("boom");
      });
      registry.subscribe("p", "c", after);

      expect(() => registry.notify("p", "c")).not.toThrow();
      expect(before).toHaveBeenCalledTimes(1);
      expect(after).toHaveBeenCalledTimes(1);
    });

    it("isolates a listener that throws a non-Error value", () => {
      const registry = createListenerRegistry();
      const after = vi.fn();
      registry.subscribe("p", "c", () => {
        throw "just a string";
      });
      registry.subscribe("p", "c", after);

      expect(() => registry.notify("p", "c")).not.toThrow();
      expect(after).toHaveBeenCalledTimes(1);
    });

    it("keeps a rejecting async listener from becoming an unhandled rejection", async () => {
      const registry = createListenerRegistry();
      const after = vi.fn();
      registry.subscribe("p", "c", async () => {
        throw new Error("async boom");
      });
      registry.subscribe("p", "c", after);

      registry.notify("p", "c");
      // Let any unhandled rejection surface; Vitest fails the run if one does.
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(after).toHaveBeenCalledTimes(1);
    });
  });

  describe("changes during a notification", () => {
    it("lets a listener unsubscribe itself without skipping the next one", () => {
      const registry = createListenerRegistry();
      const calls: string[] = [];
      const unsubscribeFirst = registry.subscribe("p", "c", () => {
        calls.push("first");
        unsubscribeFirst();
      });
      registry.subscribe("p", "c", () => calls.push("second"));

      registry.notify("p", "c");
      registry.notify("p", "c");

      expect(calls).toEqual(["first", "second", "second"]);
    });

    it("does not call a listener that an earlier listener unsubscribed", () => {
      const registry = createListenerRegistry();
      const later = vi.fn();
      let unsubscribeLater: () => void = () => {};
      registry.subscribe("p", "c", () => unsubscribeLater());
      unsubscribeLater = registry.subscribe("p", "c", later);

      registry.notify("p", "c");

      expect(later).not.toHaveBeenCalled();
    });

    it("calls a listener added during a notification from the next one", () => {
      const registry = createListenerRegistry();
      const added = vi.fn();
      let subscribed = false;
      registry.subscribe("p", "c", () => {
        if (subscribed) return;
        subscribed = true;
        registry.subscribe("p", "c", added);
      });

      registry.notify("p", "c");
      expect(added).not.toHaveBeenCalled();

      registry.notify("p", "c");
      expect(added).toHaveBeenCalledTimes(1);
    });
  });
});
