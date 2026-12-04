// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PASSING_PIECE } from "../../core/pieces/testing/fixtures";
import { fixedClock } from "../../core/time/clock";
import { DEMO_GENOMES } from "../../demo/genomes";
import en from "../../i18n/en.json";
import { createTranslator } from "../../i18n/translate";
import { openLauncher } from "./testing/launcher";
import { Desktop } from "./Desktop";

const t = createTranslator(en);
const clock = fixedClock(new Date("2026-11-30T09:00:00Z"));
const genome = {
  ...DEMO_GENOMES[2]!,
  id: "reading-log-v1",
  species: "reading-log",
  purpose: "Keep track of what you read",
};
const bornBody = { classification: "buildable", genome, origin: "model" };
const notYetBody = {
  classification: "not yet",
  explanation: "I can't grow that one yet.",
  needs: "I'd need a messaging piece for it.",
  closest: "A contact list with quick-call buttons",
  origin: "model",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let birthBodies: unknown[];
let birthFetches: Array<{ text: string; release: () => void }>;
let pieceFails: boolean;

beforeEach(() => {
  pieceFails = false;
  birthBodies = [];
  birthFetches = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/news") return json({}, 503);
      if (url === "/api/piece") {
        return pieceFails ? json({ error: "x" }, 503) : json({ piece: PASSING_PIECE, origin: "model" });
      }
      const text = (JSON.parse(String(init?.body)) as { text: string }).text;
      const body = birthBodies.shift();
      return new Promise<Response>((resolve) => {
        birthFetches.push({ text, release: () => resolve(json(body)) });
      });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function ask(text: string): Promise<void> {
  await waitFor(() => expect(document.querySelector('[data-store-ready="true"]')).not.toBeNull());
  fireEvent.change(await openLauncher(), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: t("request-bar.submit") }));
}
const dockLabels = () =>
  within(screen.getByRole("navigation", { name: t("dock.label") }))
    .getAllByRole("button")
    .map((b) => b.getAttribute("aria-label"));

describe("Desktop birth", () => {
  it("opens a focused forming window at once, then ends in a newborn after the existing tiles", async () => {
    birthBodies.push(bornBody);
    render(<Desktop week={null} clock={clock} />);
    const before = dockLabels();
    await ask("a reading log");

    const forming = await screen.findByRole("region", { name: t("birth.forming.title") }, { timeout: 500 });
    expect(forming.getAttribute("data-focused")).toBe("true");

    await waitFor(() => expect(birthFetches).toHaveLength(1));
    birthFetches[0]!.release();

    const title = t("birth.installed.title", { title: "Reading Log" });
    await screen.findByText(title, {}, { timeout: 3000 });
    const win = document.querySelector('[data-window-id="reading-log-v1"]');
    expect(win).not.toBeNull();
    const after = dockLabels();
    const tile = t("dock.open-app", { title: "Reading Log" });
    expect(after.indexOf(tile)).toBe(before.findIndex((l) => l === t("dock.new-app")));
    expect(after.slice(0, before.indexOf(t("dock.new-app")))).toEqual(
      before.slice(0, before.indexOf(t("dock.new-app"))),
    );

    // Undo removes window and tile.
    // The newest card is the birth; an Environment switch card may sit below it.
    fireEvent.click(screen.getAllByRole("button", { name: t("notification.undo") })[0]!);
    await waitFor(() => expect(dockLabels()).not.toContain(tile));
    await waitFor(() => expect(document.querySelector('[data-window-id="reading-log-v1"]')).toBeNull());
  });

  it("when growing fails, shows the not-yet panel and the Closest_Request button asks for the closest app", async () => {
    pieceFails = true;
    birthBodies.push(notYetBody, bornBody);
    render(<Desktop week={null} clock={clock} />);
    await ask("a chat app");
    await waitFor(() => expect(birthFetches).toHaveLength(1));
    birthFetches[0]!.release();

    await screen.findByText(t("birth.not-yet.title"));
    await screen.findByText(t("birth.unborn-saved"));
    expect(dockLabels()).not.toContain(t("dock.open-app", { title: "Reading Log" }));

    fireEvent.click(screen.getByRole("button", { name: t("birth.closest") }));
    await waitFor(() => expect(birthFetches).toHaveLength(2));
    expect(birthFetches[1]!.text).toBe(notYetBody.closest);
  });

  it("a not-yet request grows a piece right away, with a Growing it… window titled by the request; Undo returns the species (4.3, 11.3, 11.4)", async () => {
    birthBodies.push(notYetBody);
    render(<Desktop week={null} clock={clock} />);
    await ask("a sketch pad");
    await waitFor(() => expect(birthFetches).toHaveLength(1));
    birthFetches[0]!.release();

    await screen.findByText(t("piece.grown.title"), {}, { timeout: 3000 });
    expect(screen.queryByText(t("birth.not-yet.title"))).toBeNull();
    await waitFor(() => expect(document.querySelector("iframe")).not.toBeNull());
    expect(document.querySelector("iframe")!.getAttribute("sandbox")).toBe("allow-scripts allow-popups");

    let scope: HTMLElement | null = screen.getByText(t("piece.grown.title"));
    while (scope && !within(scope).queryByRole("button", { name: t("notification.undo") })) scope = scope.parentElement;
    fireEvent.click(within(scope!).getByRole("button", { name: t("notification.undo") }));
    await waitFor(() => expect(document.querySelector("iframe")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: t("dock.evolution-lab") }));
    await screen.findByRole("button", { name: t("piece.grow") });
  });
});
