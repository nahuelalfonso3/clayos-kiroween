import { describe, expect, it } from "vitest";
import { isDoublePress, type PressSample } from "./double-press";

const target = {} as EventTarget;
const at = (timeStamp: number, clientX = 100, clientY = 100, t: EventTarget | null = target): PressSample => ({
  target: t,
  clientX,
  clientY,
  timeStamp,
});

describe("isDoublePress", () => {
  it("is true inside 350ms and 24px, boundaries included", () => {
    expect(isDoublePress(at(0), at(200, 110, 105))).toBe(true);
    expect(isDoublePress(at(0), at(350, 124, 100))).toBe(true);
  });

  it("is false past 350ms", () => {
    expect(isDoublePress(at(0), at(351))).toBe(false);
  });

  it("is false past 24px", () => {
    expect(isDoublePress(at(0), at(100, 125, 100))).toBe(false);
    expect(isDoublePress(at(0), at(100, 118, 118))).toBe(false);
  });

  it("is false without a previous press or on another target", () => {
    expect(isDoublePress(null, at(10))).toBe(false);
    expect(isDoublePress(undefined, at(10))).toBe(false);
    expect(isDoublePress(at(0), at(10, 100, 100, {} as EventTarget))).toBe(false);
  });
});
