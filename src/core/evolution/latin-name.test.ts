import { describe, expect, it } from "vitest";
import { EPITHETS, GENERA, fnv1a, latinName } from "./latin-name";

describe("latinName", () => {
  it('is "Pecunia celeris" for spending v2, on every call', () => {
    for (let i = 0; i < 3; i += 1) expect(latinName("spending", 2)).toBe("Pecunia celeris");
  });

  it("uses the fixed genus table", () => {
    expect(latinName("workout", 1)).toBe("Exercitium prima");
    expect(latinName("news", 1)).toBe("Nuntius prima");
    expect(latinName("water", 1)).toBe("Aqua prima");
    expect(latinName("stretch", 1)).toBe("Tensio prima");
  });

  it("falls back to a hashed genus for other species", () => {
    const genus = latinName("journal", 1).split(" ")[0];
    expect(genus).toBe(GENERA[fnv1a("journal") % GENERA.length]);
    expect(latinName("journal", 1)).toBe(latinName("journal", 1));
  });

  it("cycles the epithet by version", () => {
    const n = EPITHETS.length;
    expect(latinName("spending", 1)).toBe("Pecunia prima");
    expect(latinName("spending", n)).toBe(`Pecunia ${EPITHETS[n - 1]}`);
    expect(latinName("spending", n + 1)).toBe("Pecunia prima");
  });

  it("handles a non-finite or non-positive version", () => {
    expect(latinName("spending", Number.NaN)).toBe("Pecunia prima");
    expect(latinName("spending", 0)).toBe(`Pecunia ${EPITHETS[n0()]}`);
  });
});

const n0 = () => EPITHETS.length - 1;
