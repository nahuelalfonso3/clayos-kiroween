// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { TitleBar } from "./TitleBar";

const t = createTranslator(en);
afterEach(cleanup);

describe("TitleBar", () => {
  it("renders no decorative dots and exactly one close button", () => {
    const onClose = vi.fn();
    const { container } = render(
      <TitleBar title="Spending" generationLabel="Gen 2" t={t} onClose={onClose} onDragStart={() => {}} />,
    );
    expect(container.innerHTML).not.toContain("--clay-dot-");
    expect(container.querySelectorAll("button")).toHaveLength(1);
    expect(screen.getByText("Spending")).toBeTruthy();
    expect(screen.getByText("Gen 2")).toBeTruthy();
    fireEvent.click(screen.getByRole("button"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
