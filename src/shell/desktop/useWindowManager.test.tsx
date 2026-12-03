// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWindowManager, type WindowManagerApi } from "./useWindowManager";

let api: WindowManagerApi;
const setCapture = vi.fn();

function Harness() {
  api = useWindowManager();
  return (
    <div ref={api.workAreaRef}>
      <div data-testid="bar" onPointerDown={(e) => api.startMove("a", e)} />
    </div>
  );
}

function win() {
  return api.state.windows[0]!;
}

function down(x: number, y: number) {
  fireEvent.pointerDown(screen.getByTestId("bar"), {
    pointerId: 1,
    pointerType: "touch",
    button: 0,
    clientX: x,
    clientY: y,
  });
}
function move(x: number, y: number) {
  fireEvent.pointerMove(screen.getByTestId("bar"), { pointerId: 1, pointerType: "touch", clientX: x, clientY: y });
}
function up(x: number, y: number) {
  fireEvent.pointerUp(screen.getByTestId("bar"), { pointerId: 1, pointerType: "touch", clientX: x, clientY: y });
}

beforeEach(() => {
  setCapture.mockClear();
  Object.defineProperty(Element.prototype, "setPointerCapture", { configurable: true, value: setCapture });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800, toJSON: () => ({}),
  });
  render(<Harness />);
  act(() => api.dispatch({ type: "open", id: "a", kind: "app" }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useWindowManager pointer handling (3.3, 3.5, 3.6, 3.7)", () => {
  it("captures the pointer on the pressed element", () => {
    down(100, 100);
    expect(setCapture).toHaveBeenCalledWith(1);
    expect(setCapture.mock.contexts[0]).toBe(screen.getByTestId("bar"));
  });

  it("moves the window with a touch pointer drag", () => {
    const { x, y } = win();
    down(100, 100);
    move(150, 130);
    up(150, 130);
    expect(win().x).toBe(x + 50);
    expect(win().y).toBe(y + 30);
  });

  it("toggles maximize on a double press", () => {
    down(100, 100);
    up(100, 100);
    expect(win().state).toBe("normal");
    down(102, 101);
    up(102, 101);
    expect(win().state).toBe("maximized");
  });

  it("does not maximize for two distant taps", () => {
    down(100, 100);
    up(100, 100);
    down(400, 400);
    up(400, 400);
    expect(win().state).toBe("normal");
  });

  it("restores a maximized window under the pointer when dragged", () => {
    act(() => api.dispatch({ type: "toggleMaximize", id: "a" }));
    expect(win().state).toBe("maximized");
    down(500, 20);
    move(502, 21); // inside the 4px threshold: still maximized
    expect(win().state).toBe("maximized");
    move(600, 60);
    const w = win();
    expect(w.state).toBe("normal");
    expect(w.x).toBeLessThanOrEqual(600);
    expect(w.x + w.width).toBeGreaterThanOrEqual(600);
    expect(w.x).toBe(600 - 0.5 * w.width);
    up(600, 60);
    expect(win().state).toBe("normal"); // no edge snap after a maximized drag
  });
});
