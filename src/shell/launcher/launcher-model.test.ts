import { describe, expect, it } from "vitest";
import { launcherResults, routeRequest, type LauncherApp, type LauncherUnborn } from "./launcher-model";

const app = (n: number, title: string): LauncherApp => ({ id: `a${n}`, species: `s${n}`, title });
const unb = (n: number, request: string): LauncherUnborn => ({ id: `u${n}`, request });

describe("launcherResults", () => {
  it("returns nothing for a blank query", () => {
    expect(launcherResults("   ", [app(1, "Spending")], [], "en")).toEqual([]);
  });

  it("ignores accents and case", () => {
    const r = launcherResults("MÚSICA", [app(1, "musica"), app(2, "Timer")], [], "en");
    expect(r.map((i) => i.kind)).toEqual(["app", "grow"]);
    const r2 = launcherResults("reloj", [app(1, "Relój mundial")], [], "es");
    expect(r2[0]?.kind).toBe("app");
  });

  it("matches word prefixes, not substrings", () => {
    const apps = [app(1, "Dev News"), app(2, "Seven Minute Workout")];
    expect(launcherResults("wor", apps, [], "en").filter((i) => i.kind === "app")).toHaveLength(1);
    expect(launcherResults("ork", apps, [], "en").filter((i) => i.kind === "app")).toHaveLength(0);
    expect(launcherResults("dev ne", apps, [], "en").filter((i) => i.kind === "app")).toHaveLength(1);
  });

  it("caps apps at 5 and unborn at 3, newest unborn first", () => {
    const apps = Array.from({ length: 8 }, (_, i) => app(i, `Note ${i}`));
    const unborn = Array.from({ length: 5 }, (_, i) => unb(i, `note idea ${i}`));
    const r = launcherResults("note", apps, unborn, "en");
    expect(r.filter((i) => i.kind === "app")).toHaveLength(5);
    const u = r.filter((i) => i.kind === "unborn");
    expect(u.map((i) => (i.kind === "unborn" ? i.unborn.id : ""))).toEqual(["u4", "u3", "u2"]);
  });

  it("puts the grow action last with trimmed text and a route", () => {
    const r = launcherResults("  notes  ", [app(1, "Notes")], [unb(1, "notes thing")], "en");
    expect(r[r.length - 1]).toEqual({ kind: "grow", text: "notes", route: "birth" });
    const look = launcherResults("modo oscuro", [], [], "es");
    expect(look).toEqual([{ kind: "grow", text: "modo oscuro", route: "look" }]);
  });
});

describe("routeRequest", () => {
  const at = new Date(0);
  it("routes chips to birth even with look wording", () => {
    expect(routeRequest({ text: "make it feel like a library", source: "suggestion", at }, "en")).toBe("birth");
  });
  it("routes typed look text to look and app text to birth", () => {
    expect(routeRequest({ text: "dark mode", source: "typed", at }, "en")).toBe("look");
    expect(routeRequest({ text: "a weekly meal planner", source: "typed", at }, "en")).toBe("birth");
  });
});
