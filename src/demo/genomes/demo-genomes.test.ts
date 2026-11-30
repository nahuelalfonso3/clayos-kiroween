// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { routeFile } from "../../../scripts/validation-registry";
import { parseAppGenome } from "../../core/genome/validate";
import type { AppGenome } from "../../core/genome/schema";
import { createInMemoryStore, DEMO_PROFILE_ID } from "../../core/store";
import { fixedClock } from "../../core/time/clock";
import { createRandom } from "../../core/time/random";
import { GenomeRenderer } from "../../shell/renderer/GenomeRenderer";
import devNewsRaw from "./dev-news-v1.json";
import spendingRaw from "./spending-v1.json";
import workoutRaw from "./7-minute-workout-v1.json";

const FILES = [
  { path: "src/demo/genomes/7-minute-workout-v1.json", raw: workoutRaw, species: "7-minute-workout" },
  { path: "src/demo/genomes/spending-v1.json", raw: spendingRaw, species: "spending" },
  { path: "src/demo/genomes/dev-news-v1.json", raw: devNewsRaw, species: "dev-news" },
] as const;

function parsed(raw: unknown): AppGenome {
  const result = parseAppGenome(raw);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.value;
}

afterEach(() => cleanup());

describe("demo genome files (25.2, 25.3)", () => {
  for (const file of FILES) {
    describe(file.path, () => {
      it("passes parseAppGenome and routes to the app genome schema", () => {
        expect(parseAppGenome(file.raw).ok).toBe(true);
        expect(routeFile(file.path)?.schemaName).toBe("app-genome");
      });

      it("is a first generation with id <species>-v1", () => {
        const genome = parsed(file.raw);
        expect(genome.gen).toBe(1);
        expect(genome.parents).toEqual([]);
        expect(genome.species).toBe(file.species);
        expect(genome.id).toBe(`${file.species}-v1`);
      });
    });
  }
});

describe("7-Minute Workout shape (25.4)", () => {
  const genome = parsed(workoutRaw);

  it("holds one timer block of twelve 30-second exercises with 10-second rests, ending on timerDone", () => {
    expect(genome.blocks).toHaveLength(1);
    const block = genome.blocks[0]!;
    expect(block.type).toBe("timer");
    const steps = (block.props as { steps: { label: string; seconds: number }[] }).steps;
    const exercises = steps.filter((s) => s.label !== "Rest");
    const rests = steps.filter((s) => s.label === "Rest");
    expect(exercises).toHaveLength(12);
    expect(rests).toHaveLength(11);
    expect(exercises.every((s) => s.seconds === 30)).toBe(true);
    expect(rests.every((s) => s.seconds === 10)).toBe(true);
    // Rests sit between exercises: exercise, rest, exercise, ...
    steps.forEach((s, i) => expect(s.label === "Rest").toBe(i % 2 === 1));
    expect(genome.end?.when).toBe("timerDone");
  });
});

describe("Spending shape (25.5)", () => {
  const genome = parsed(spendingRaw);

  it("orders form, text, chart, list", () => {
    expect(genome.blocks.map((b) => b.type)).toEqual(["form", "text", "chart", "list"]);
  });

  it("has one free-text field with the placeholder, writing expenses", () => {
    const form = genome.blocks[0]!;
    expect(form.writes).toBe("expenses");
    const fields = (form.props as { fields: { kind: string; placeholder?: string }[] }).fields;
    expect(fields).toHaveLength(1);
    expect(fields[0]!.kind).toBe("free-text");
    expect(fields[0]!.placeholder).toBe("Coffee 180");
  });

  it("reads expenses in the text, chart and list blocks", () => {
    for (const block of genome.blocks.slice(1)) expect(block.reads).toBe("expenses");
  });
});

describe("Dev News shape (25.6)", () => {
  const genome = parsed(devNewsRaw);

  it("holds text then cards with markAsRead, both reading news", () => {
    expect(genome.blocks.map((b) => b.type)).toEqual(["text", "cards"]);
    expect(genome.blocks.every((b) => b.reads === "news")).toBe(true);
    expect((genome.blocks[1]!.props as { markAsRead?: boolean }).markAsRead).toBe(true);
  });

  it("ends on allRead with its message", () => {
    expect(genome.end).toEqual({ when: "allRead", message: "You're up to date." });
  });
});

describe("demo genomes through GenomeRenderer with a real in-memory store", () => {
  function draw(raw: unknown) {
    const { store } = createInMemoryStore();
    store.defineCollection(DEMO_PROFILE_ID, {
      name: "expenses",
      fields: ["entry", "label", "amount", "at"],
      systemSource: false,
    });
    return render(
      createElement(GenomeRenderer, {
        input: raw,
        store,
        profileId: DEMO_PROFILE_ID,
        clock: fixedClock(new Date(2026, 10, 23, 12)),
        random: createRandom(1),
        sink: () => {},
      }),
    );
  }

  for (const file of FILES) {
    it(`${file.species} draws every block and never the still-forming line`, async () => {
      const { container } = draw(file.raw);
      const ids = parsed(file.raw).blocks.map((b) => b.id);
      await waitFor(() => {
        for (const id of ids) expect(container.querySelector(`[data-block-id="${id}"]`)).not.toBeNull();
      });
      expect(screen.queryByText(/still forming/i)).toBeNull();
    });
  }

  it("spending shows its Coffee 180 placeholder", async () => {
    draw(spendingRaw);
    expect(await screen.findByPlaceholderText("Coffee 180")).toBeTruthy();
  });
});
