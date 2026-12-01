// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { FirstUpRow } from "./FirstUpRow";

const t = createTranslator(en);
const four = [
  { id: "7-minute-workout", species: "7-minute-workout" },
  { id: "spending", species: "spending" },
  { id: "dev-news", species: "dev-news" },
  { id: "extra", species: "extra" },
];

afterEach(cleanup);

describe("FirstUpRow", () => {
  it("shows at most three tiles (6.4)", () => {
    render(<FirstUpRow featured={four} windowCount={0} t={t} onOpenApp={vi.fn()} />);
    expect(screen.getAllByRole("button")).toHaveLength(3);
    expect(screen.getByRole("region", { name: "First up" })).toBeTruthy();
  });

  it("is hidden with a window open (6.5)", () => {
    const { container } = render(<FirstUpRow featured={four} windowCount={1} t={t} onOpenApp={vi.fn()} />);
    expect(container.innerHTML).toBe("");
  });

  it("is hidden with no Featured_Apps", () => {
    const { container } = render(<FirstUpRow featured={[]} windowCount={0} t={t} onOpenApp={vi.fn()} />);
    expect(container.innerHTML).toBe("");
  });

  it("calls openTile with the tile id on press", () => {
    const onOpenApp = vi.fn();
    render(<FirstUpRow featured={four} windowCount={0} t={t} onOpenApp={onOpenApp} />);
    fireEvent.click(screen.getByRole("button", { name: "Open Spending" }));
    expect(onOpenApp).toHaveBeenCalledWith("spending");
  });

  it("renders an App_Title with markup as text (20.1)", () => {
    const { container } = render(
      <FirstUpRow
        featured={[{ id: "x", species: "<img src=x>" }]}
        windowCount={0}
        t={t}
        onOpenApp={vi.fn()}
      />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("<img src=x>");
  });
});
