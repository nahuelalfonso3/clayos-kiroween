import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import en from "./en.json";
import { catalogDrift } from "./index";

// Unit tests for the English string catalog (Requirements 13.1, 13.2).
// The catalog is imported as JSON, the same way the boot page imports it, and
// its raw text is also read from disk for the checks a parsed object hides
// (duplicate keys, the trailing newline).

const EN_PATH = fileURLToPath(new URL("./en.json", import.meta.url));
const ES_PATH = fileURLToPath(new URL("./es.json", import.meta.url));

/** The catalog seen as an untyped map, so the shape checks do not trust the inferred JSON type. */
const catalog: Record<string, unknown> = en;
const entries = Object.entries(catalog);

/** Dotted, lower-case keys. Hyphens are allowed inside a segment (`request-bar.placeholder`). */
const KEY_PATTERN = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;

/** Every key written in the raw file text, in order. A flat catalog has one key per line start. */
function rawKeys(text: string): string[] {
  return [...text.matchAll(/^\s*"((?:[^"\\]|\\.)*)"\s*:/gm)].map((match) => match[1] as string);
}

describe("en.json shape (Requirement 13.1)", () => {
  it("is a plain object, not an array and not null", () => {
    expect(typeof catalog).toBe("object");
    expect(catalog).not.toBeNull();
    expect(Array.isArray(catalog)).toBe(false);
  });

  it("is not empty", () => {
    expect(entries.length).toBeGreaterThan(0);
  });

  it("is flat: every value is a string, with no nested object or array", () => {
    for (const [key, value] of entries) {
      expect(typeof value, `value of "${key}"`).toBe("string");
    }
  });

  it("has a non-empty string for every key", () => {
    for (const [key, value] of entries) {
      expect((value as string).trim().length, `value of "${key}"`).toBeGreaterThan(0);
    }
  });

  it("has no leading or trailing whitespace in any value", () => {
    for (const [key, value] of entries) {
      expect(value, `value of "${key}"`).toBe((value as string).trim());
    }
  });

  it("uses non-empty keys without whitespace", () => {
    for (const [key] of entries) {
      expect(key.length).toBeGreaterThan(0);
      expect(key, `key "${key}"`).not.toMatch(/\s/);
    }
  });

  it("uses dotted lower-case keys such as `os.title` and `request-bar.placeholder`", () => {
    for (const [key] of entries) {
      expect(key, `key "${key}"`).toMatch(KEY_PATTERN);
    }
    expect("request-bar.placeholder").toMatch(KEY_PATTERN);
    expect("Os.title").not.toMatch(KEY_PATTERN);
    expect("title").not.toMatch(KEY_PATTERN);
  });
});

describe("en.json keys the boot page uses (Requirement 13.1)", () => {
  it("has `os.title` with the product name", () => {
    expect(en["os.title"]).toBe("ClayOS");
  });

  it("has `os.description` with the tagline", () => {
    expect(en["os.description"]).toBe("An operating system made of clay: it molds itself to you.");
  });
});

describe("en.json raw file", () => {
  const raw = readFileSync(EN_PATH, "utf8");

  it("parses to the same catalog the JSON import gives", () => {
    expect(JSON.parse(raw)).toEqual(en);
  });

  it("has no duplicate keys, which JSON.parse would silently collapse", () => {
    const keys = rawKeys(raw);
    const seen = new Set<string>();
    const duplicates = keys.filter((key) => {
      const repeated = seen.has(key);
      seen.add(key);
      return repeated;
    });
    expect(duplicates).toEqual([]);
    expect(keys.length).toBe(entries.length);
  });

  it("ends with a newline", () => {
    expect(raw.endsWith("\n")).toBe(true);
  });
});

describe("Spanish catalog (clayos-extras 5.1-5.4, 6.1)", () => {
  const raw = readFileSync(ES_PATH, "utf8");
  const esCatalog: Record<string, unknown> = JSON.parse(raw);

  it("exists and ends with a newline", () => {
    expect(existsSync(ES_PATH)).toBe(true);
    expect(raw.endsWith("\n")).toBe(true);
  });

  it("has exactly the keys of en.json, all matching the key pattern", () => {
    expect(Object.keys(esCatalog).sort()).toEqual(Object.keys(catalog).sort());
    for (const key of Object.keys(esCatalog)) expect(key).toMatch(KEY_PATTERN);
  });

  it("has a non-empty string without edge whitespace for every key", () => {
    for (const [key, value] of Object.entries(esCatalog)) {
      expect(typeof value, key).toBe("string");
      expect((value as string).trim().length, key).toBeGreaterThan(0);
      expect(value, key).toBe((value as string).trim());
    }
  });

  it("has no duplicate keys in the raw file", () => {
    expect(rawKeys(raw).length).toBe(Object.keys(esCatalog).length);
  });

  it("keeps the same Placeholders as English for every key", () => {
    expect(catalogDrift(en, esCatalog as Record<string, string>)).toEqual({
      missing: [],
      extra: [],
      placeholderMismatch: [],
    });
  });

  it("names the languages in their own words", () => {
    expect(esCatalog["settings.language.en"]).toBe("English");
    expect(esCatalog["settings.language.es"]).toBe("Español");
  });
});

describe("visual DNA catalog (clayos-visual-dna 1.3, 15.2, 15.4)", () => {
  const VISUAL_KEYS = [
    "dock.visual-dna",
    "lab.visual-dna",
    "visual.title",
    "visual.eyebrow",
    "visual.intro",
    "visual.generations.label",
    "visual.genes.label",
    "visual.why.label",
    "visual.card.gen",
    "visual.card.parent",
    "visual.card.born",
    "visual.origin.installed",
    "visual.origin.example",
    "visual.origin.evolved",
    "visual.origin.asked",
    "visual.origin.edited",
    "visual.cause",
    "visual.gene.lock",
    "visual.gene.lock.partial",
    "visual.gene.lock.open",
    "visual.editor.apply",
    "visual.editor.lock",
    "visual.editor.unlock",
    "visual.editor.locked",
    "visual.editor.form.color",
    "visual.editor.form.range",
    "visual.editor.form.choice",
    "visual.edited.reason",
    "visual.edited.title",
    "visual.reject.contrast.pair",
    "visual.ask.placeholder",
    "visual.ask.submit",
    "visual.ask.safety",
    "visual.ask.waiting",
    "visual.ask.still-works",
    "visual.restored.title",
    "visual.restored.reason",
    "visual.undo.too-late.title",
    "visual.undo.too-late.reason",
    "visual.unreadable.title",
    "visual.unreadable.reason",
  ];
  /** Typed_Error codes the Visual_Client can receive, plus a failed call. */
  const ERROR_SLUGS = [
    "method-not-allowed",
    "too-large",
    "invalid-input",
    "rate-limited",
    "daily-cap-reached",
    "cache-only",
    "failed",
  ];
  /** Rejection_Reason kinds, plus the no-answer case. */
  const REJECT_SLUGS = ["invalid", "locked", "bounds", "contrast", "no-change", "no-answer"];

  it("has every new key", () => {
    for (const key of VISUAL_KEYS) {
      expect(catalog[key], `key "${key}"`).toBeTypeOf("string");
      expect(key).toMatch(KEY_PATTERN);
    }
  });

  it("has a title and a one-sentence reason for every error code and failed", () => {
    for (const slug of ERROR_SLUGS) {
      expect(catalog[`visual.error.${slug}.title`], `${slug} title`).toBeTypeOf("string");
      expect(catalog[`visual.error.${slug}.reason`], `${slug} reason`).toBeTypeOf("string");
    }
  });

  it("has a title and a one-sentence reason for every Rejection_Reason and no-answer", () => {
    for (const slug of REJECT_SLUGS) {
      expect(catalog[`visual.reject.${slug}.title`], `${slug} title`).toBeTypeOf("string");
      expect(catalog[`visual.reject.${slug}.reason`], `${slug} reason`).toBeTypeOf("string");
    }
  });

  it("keeps every reason short: one sentence", () => {
    const keys = [
      ...ERROR_SLUGS.map((s) => `visual.error.${s}.reason`),
      ...REJECT_SLUGS.map((s) => `visual.reject.${s}.reason`),
    ];
    for (const key of keys) {
      const sentences = (catalog[key] as string).split(/(?<=[.!?])\s+/).filter(Boolean);
      expect(sentences.length, key).toBe(1);
    }
  });
});

describe("evolution catalog (clayos-evolution Requirements 12, 13, 14, 15, 18, 19)", () => {
  const NEW_KEYS = [
    "evolution.first-nickname",
    "evolution.mutate-now",
    "evolution.mutate-now.busy",
    "evolution.mutate-now.forming",
    "evolution.mutate-now.waiting",
    "evolution.dividing.title",
    "evolution.dividing.reason",
    "evolution.live.banner",
    "evolution.live.next-turn",
    "evolution.live.meter",
    "evolution.early-result.label",
    "evolution.survived.steps",
    "evolution.survived.time",
    "evolution.survived.abandoned",
    "evolution.survived.regret",
    "evolution.survived.similar-steps",
    "evolution.survived.similar-abandoned",
    "evolution.survived.similar-regret",
    "evolution.survived.kept",
    "evolution.survived.untested",
    "evolution.survived.too-few",
    "evolution.selection.title",
    "evolution.extinct.title",
    "evolution.extinct.reason",
    "evolution.cause.lost",
    "evolution.cause.stopped",
    "evolution.cause.replaced",
    "evolution.cause.extinct",
    "evolution.revived.title",
    "evolution.revived.reason",
    "evolution.lock.title",
    "evolution.lock.reason",
    "lab.title",
    "topbar.time-recovered",
    "topbar.time-recovered.short",
    "topbar.time-recovered.seconds",
  ];
  /** Typed_Error codes of the birth and mutation endpoints. */
  const ERROR_CODES = [
    "method_not_allowed",
    "too_large",
    "invalid_input",
    "rate_limited",
    "daily_cap_reached",
    "cache_only",
  ];

  it("has every new key, and every key matches the key pattern", () => {
    for (const key of NEW_KEYS) {
      expect(typeof catalog[key], `key "${key}"`).toBe("string");
      expect(key).toMatch(KEY_PATTERN);
    }
  });

  it("has a title and a reason for every Typed_Error code", () => {
    for (const code of ERROR_CODES) {
      const slug = code.replaceAll("_", "-");
      expect(catalog[`evolution.error.${slug}.title`], `${slug} title`).toBeTypeOf("string");
      expect(catalog[`evolution.error.${slug}.reason`], `${slug} reason`).toBeTypeOf("string");
    }
  });

  it("has a title and a reason for a failed call and for the No_Mutation_Answer", () => {
    for (const prefix of ["evolution.error.failed-call", "evolution.no-mutation"]) {
      expect(catalog[`${prefix}.title`], `${prefix} title`).toBeTypeOf("string");
      expect(catalog[`${prefix}.reason`], `${prefix} reason`).toBeTypeOf("string");
    }
  });

  it("says the demo apps and the suggested apps can still mutate when the model is out of reach", () => {
    for (const slug of ["daily-cap-reached", "cache-only"]) {
      expect(catalog[`evolution.error.${slug}.reason`]).toMatch(/demo apps and the suggested apps can still mutate/);
    }
  });

  it("has the lab keys the Evolution lab will read", () => {
    const labKeys = entries.filter(([key]) => key.startsWith("lab.")).length;
    expect(labKeys).toBeGreaterThan(10);
  });
});

describe("adapt catalog (clayos-adapt Requirements 4.4, 20.2)", () => {
  const ENVS = ["everyday", "morning", "study", "night"];
  const REASON_KEYS = [
    "environment.reason.calendar.study",
    "environment.reason.block-ended.everyday",
    "environment.reason.clock-night.night",
    "environment.reason.clock-morning.morning",
    "environment.reason.clock-day.everyday",
    ...ENVS.map((e) => `environment.reason.pin.${e}`),
    ...ENVS.map((e) => `environment.reason.unpin.${e}`),
  ];
  const ADAPT_KEYS = [
    ...ENVS.map((e) => `environment.name.${e}`),
    "environment.since",
    "environment.pinned",
    "environment.chip",
    "environment.menu.label",
    "environment.menu.pin",
    "environment.menu.unpin",
    "environment.switched.title",
    "environment.look.kept.locked",
    "environment.look.kept.gone",
    "environment.look.kept.other",
    "environment.first-up",
    ...REASON_KEYS,
    "calendar.import",
    "calendar.remove",
    "calendar.status",
    "calendar.status.none",
    "calendar.imported.title",
    "calendar.imported.reason",
    "calendar.imported-none.reason",
    "calendar.too-large.title",
    "calendar.too-large.reason",
    "calendar.unreadable.title",
    "calendar.unreadable.reason",
    "memory.title",
    "memory.intro",
    "memory.empty",
    "memory.edit",
    "memory.delete",
    "memory.gone",
    "memory.forgotten.selection",
    "memory.forgotten.cause",
    "memory.look-removed.title",
    "memory.look-removed.reason",
    "memory.delete-failed.title",
    "memory.delete-failed.reason",
    "settings.title",
    "settings.mode.label",
    "dock.settings",
    "window.menu",
    "window.mode.follow",
    "window.mode.focused",
    "window.mode.free",
    "profile.start",
    "profile.back-to-demo",
    "profile.born.title",
    "profile.born.reason",
    "profile.unsaved.title",
    "profile.unsaved.reason",
    "share.title",
    "share.text",
    "share.copy-text",
    "share.copy-json",
    "share.never-sent",
  ];
  const oneSentence = (text: string) => text.split(/(?<=[.!?])\s+/).filter(Boolean).length === 1;

  it("has every key, and every key matches the key pattern", () => {
    for (const key of ADAPT_KEYS) {
      expect(catalog[key], `key "${key}"`).toBeTypeOf("string");
      expect(key).toMatch(KEY_PATTERN);
    }
  });

  it("writes every environment reason as exactly one sentence", () => {
    const keys = entries.map(([key]) => key).filter((key) => key.startsWith("environment.reason."));
    expect(keys.length).toBeGreaterThanOrEqual(REASON_KEYS.length);
    for (const key of keys) {
      expect(oneSentence(catalog[key] as string), key).toBe(true);
    }
  });

  it("pairs every .title under calendar, memory, profile and share with a one-sentence .reason", () => {
    // memory.title and share.title name a window; memory.intro and share.text pair with them instead.
    const exempt = new Set(["memory.title", "share.title"]);
    const titles = entries
      .map(([key]) => key)
      .filter((key) => /^(calendar|memory|profile|share)\..*\.?title$/.test(key) && key.endsWith(".title"))
      .filter((key) => !exempt.has(key));
    expect(titles.length).toBeGreaterThan(0);
    for (const title of titles) {
      const reason = title.replace(/\.title$/, ".reason");
      expect(catalog[reason], `${reason} for ${title}`).toBeTypeOf("string");
      expect(oneSentence(catalog[reason] as string), reason).toBe(true);
    }
  });
});

describe("judges catalog (clayos-judges Requirements 1.5, 16.2)", () => {
  const JUDGES_KEYS = [
    "landing.title",
    "landing.description",
    "landing.tagline",
    "landing.pitch",
    "landing.open",
    "landing.moment.birth",
    "landing.moment.mutate",
    "landing.moment.visual",
    "landing.today",
    "landing.simulated",
    "landing.repo",
    "landing.license",
    "install.button",
    "install.installed",
    "install.ios",
    "install.other",
    "qr.alt",
    "qr.caption",
    "qr.placeholder",
    "tour.title",
    "tour.ask",
    "tour.mutate",
    "tour.visual",
    "tour.dismiss",
    "tour.needs-app",
    "settings.show-tour",
    "slider.title",
    "slider.subtitle",
    "slider.day",
    "slider.play",
    "slider.pause",
    "slider.value",
    "simulated.label",
    "simulated.memory",
    "simulated.share",
  ];

  it("has every key, and every key matches the key pattern", () => {
    for (const key of JUDGES_KEYS) {
      expect(catalog[key], `key "${key}"`).toBeTypeOf("string");
      expect(key).toMatch(KEY_PATTERN);
    }
  });

  it("has landing.tagline and landing.pitch equal to the product sentences", () => {
    expect(catalog["landing.tagline"]).toBe("An operating system made of clay: it molds itself to you.");
    expect(catalog["landing.pitch"]).toBe(
      "Every operating system gives everyone the same apps. ClayOS grows its own for you, and keeps evolving them, and itself.",
    );
  });

  it("keeps landing.today honest: no kernel, no full operating system", () => {
    const today = (catalog["landing.today"] as string).toLowerCase();
    expect(today).not.toContain("kernel");
    expect(today).not.toContain("full operating system");
  });

  it("keeps the {url}, {n} and {day} placeholders", () => {
    expect(catalog["qr.alt"]).toContain("{url}");
    expect(catalog["slider.day"]).toContain("{n}");
    expect(catalog["slider.value"]).toContain("{day}");
  });
});
