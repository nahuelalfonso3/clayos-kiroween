// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { toCssVariables } from "../../core/visual";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { LivePreview } from "./LivePreview";
import { SHIPPED_GENERATIONS } from "./shipped-generations";

const t = createTranslator(en);
const dusk = SHIPPED_GENERATIONS[1]!;

afterEach(cleanup);

describe("LivePreview", () => {
  it("is an inert, hidden theme scope", () => {
    render(<LivePreview t={t} previewed={dusk} />);
    const root = screen.getByTestId("live-preview");
    expect(root.hasAttribute("data-clay-theme-scope")).toBe(true);
    expect(root.hasAttribute("inert")).toBe(true);
    expect(root.getAttribute("aria-hidden")).toBe("true");
  });

  it("holds no focusable control", () => {
    render(<LivePreview t={t} previewed={dusk} />);
    const root = screen.getByTestId("live-preview");
    expect(root.querySelectorAll("button, a, input, select, textarea, [tabindex]")).toHaveLength(0);
  });

  it("applies only the variables of the previewed genome", () => {
    render(<LivePreview t={t} previewed={dusk} />);
    const style = screen.getByTestId("live-preview").style;
    const expected = toCssVariables(dusk) as Record<string, string>;
    expect(style.length).toBe(Object.keys(expected).length);
    for (const [name, value] of Object.entries(expected)) {
      expect(style.getPropertyValue(name)).toBe(String(value));
    }
  });
});
