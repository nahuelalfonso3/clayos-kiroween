// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Block } from "../core/genome";
import { fixedClock } from "../core/time/clock";
import { createRandom } from "../core/time/random";
import en from "../i18n/en.json";
import { createTranslator } from "../i18n/translate";
import { Cards } from "./cards/Cards";
import { Chart } from "./chart/Chart";
import { Form } from "./form/Form";
import { List } from "./list/List";
import { Text } from "./text/Text";
import type { KitPieceComponent, KitRecord } from "./types";
const t = createTranslator(en);
afterEach(cleanup);
function draw(
  Piece: KitPieceComponent,
  type: string,
  props: Record<string, unknown>,
  records: readonly KitRecord[] = [],
  extra: { writes?: string } = {},
) {
  const block = { id: "b", type, props, reads: "items", ...extra } as unknown as Block;
  return render(
    <Piece
      block={block}
      records={records}
      state="ready"
      clock={fixedClock(new Date(2025, 0, 10, 12))}
      random={createRandom(1)}
      t={t}
      emit={vi.fn()}
      write={vi.fn(() => Promise.resolve({ ok: true as const }))}
      reportEnd={vi.fn()}
      retry={vi.fn()}
    />,
  );
}
const at = (day: number): string => new Date(2025, 0, day, 10).toISOString();
const chartRecords: KitRecord[] = [
  { id: "a", at: at(9), amount: 5 },
  { id: "b", at: at(10), amount: 12 },
];
describe("chart look props", () => {
  it("draws bars by default and a dashed goal line", () => {
    const { container } = draw(Chart, "chart", { goal: 10 }, chartRecords);
    expect(container.querySelector("[data-chart-kind='bars']")).not.toBeNull();
    expect(container.querySelector("[data-goal-line]")).not.toBeNull();
  });
  it("draws a line", () => {
    const { container } = draw(Chart, "chart", { kind: "line" }, chartRecords);
    expect(container.querySelector("[data-chart-line]")).not.toBeNull();
    expect(container.querySelectorAll("rect").length).toBe(0);
  });
  it("draws a progress ring with the goal", () => {
    const { container } = draw(Chart, "chart", { kind: "progress", goal: 20 }, chartRecords);
    expect(container.querySelector("[data-progress='60']")).not.toBeNull();
    expect(screen.getByText("12 of 20 today")).toBeTruthy();
  });
  it("falls back to bars when progress has no goal", () => {
    const { container } = draw(Chart, "chart", { kind: "progress" }, chartRecords);
    expect(container.querySelector("[data-chart-kind='bars']")).not.toBeNull();
  });
});
describe("list, cards, text and form look props", () => {
  const rows: KitRecord[] = [{ id: "1", label: "Run", amount: 3 }];
  it("list styles", () => {
    for (const [style, marker] of [
      ["checklist", "[data-checklist-mark]"],
      ["timeline", "[data-timeline-dot]"],
    ] as const) {
      const { container } = draw(List, "list", { style, fields: ["label", "amount"] }, rows);
      expect(container.querySelector(`[data-list-style='${style}']`)).not.toBeNull();
      expect(container.querySelector(marker)).not.toBeNull();
      cleanup();
    }
    const { container } = draw(List, "list", { style: "compact", fields: ["label"] }, rows);
    expect(container.querySelector("li")?.className).toContain("text-xs");
  });
  it("cards layout and accentField", () => {
    const recs: KitRecord[] = [{ id: "1", title: "Soup", cuisine: "Thai" }];
    const { container } = draw(Cards, "cards", { layout: "grid", accentField: "cuisine", fields: ["title"] }, recs);
    expect(container.querySelector("[data-cards-layout='grid']")).not.toBeNull();
    expect(screen.getByText("Thai").getAttribute("data-accent-field")).toBe("cuisine");
  });
  it("cards stay a stack by default", () => {
    const { container } = draw(Cards, "cards", {}, [{ id: "1", title: "Soup" }]);
    expect(container.querySelector("[data-cards-layout='stack']")).not.toBeNull();
    expect(container.querySelector("[data-accent-field]")).toBeNull();
  });
  it("text stat splits label and value", () => {
    const { container } = draw(Text, "text", { template: "This week: 1,240", style: "stat" });
    expect(container.querySelector("[data-text-style='stat']")).not.toBeNull();
    expect(screen.getByText("1,240")).toBeTruthy();
    expect(screen.getByText("This week")).toBeTruthy();
  });
  it("text stays plain by default", () => {
    const { container } = draw(Text, "text", { template: "Hello" });
    expect(container.querySelector("[data-text-style]")).toBeNull();
  });
  it("form submitLabel replaces Save, and Save stays the default", () => {
    draw(Form, "form", { submitLabel: "Log pages", fields: [{ name: "n", kind: "number", placeholder: "Pages" }] }, [], { writes: "items" });
    expect(screen.getByRole("button", { name: "Log pages" })).toBeTruthy();
    cleanup();
    draw(Form, "form", { fields: [{ name: "n", kind: "number", placeholder: "Pages" }] }, [], { writes: "items" });
    expect(screen.getByRole("button", { name: en["form.submit"] })).toBeTruthy();
  });
});
