import { vi } from "vitest";
import en from "../../i18n/en.json";
import { createInMemoryStore } from "../../core/store";
import type { DataStore } from "../../core/store";
import type { Clock } from "../../core/time/clock";
import { createRandom } from "../../core/time/random";
import { DEFAULT_VISUAL_GENOME, type VisualGenome } from "../../core/visual";
import { createTranslator } from "../../i18n/translate";
import type { VisualClient } from "../../ai/visual-client";
import type { Scheduler } from "../birth/birth-handler";
import type { ShellNotification } from "../notifications/notifications";
import { createLookHost, type LookHost } from "../visual-dna/look-host";
import { createEnvironmentHost, type EnvironmentHost, type EnvironmentHostDeps } from "./environment-host";

/** Test-only wiring: a real LookHost over an in-memory store, a fake Scheduler and a movable Clock. */
export const PROFILE = "demo";
export const t = createTranslator(en as Record<string, string>);

export function shipped(): VisualGenome[] {
  const base = structuredClone(DEFAULT_VISUAL_GENOME);
  const dusk = { ...structuredClone(DEFAULT_VISUAL_GENOME), id: "visual-dusk", name: "Dusk", gen: 2, parents: [base.id] };
  dusk.colors = { ...dusk.colors, ground: "#E9E2D3" };
  return [base, dusk];
}

export interface Harness {
  host: EnvironmentHost;
  lookHost: LookHost;
  store: DataStore;
  notes: ShellNotification[];
  dismissed: string[];
  setNow(iso: string): void;
  tick(): void;
}

export function harness(opts: {
  now: string;
  environment?: unknown[];
  studyBlocks?: unknown[];
  uses?: EnvironmentHostDeps["uses"];
  installed?: EnvironmentHostDeps["installed"];
}): Harness {
  const store = createInMemoryStore().store;
  store.defineCollection(PROFILE, { name: "visuals", fields: ["kind", "status"], systemSource: false });
  store.defineCollection(PROFILE, { name: "environment", fields: ["current"], systemSource: false });
  store.defineCollection(PROFILE, { name: "study-blocks", fields: ["kind"], systemSource: false });
  let ms = new Date(opts.now).getTime();
  const clock: Clock = { now: () => new Date(ms) };
  const notes: ShellNotification[] = [];
  const dismissed: string[] = [];
  const notify = (n: ShellNotification): void => void notes.push(n);
  const lookHost = createLookHost({
    store,
    profileId: PROFILE,
    clock,
    random: createRandom(7),
    t,
    root: document.createElement("div"),
    reducedMotion: () => true,
    timeZone: "UTC",
    shipped: shipped(),
    client: { requestVisual: vi.fn() } as unknown as VisualClient,
    recorder: { recordLookSignal: vi.fn(), forgetLookSignal: vi.fn() },
    initial: { records: [], signals: [] },
    notify,
  });
  let tickFn: () => void = () => undefined;
  const scheduler: Scheduler = {
    every(fn) {
      tickFn = fn;
      return () => undefined;
    },
  };
  const host = createEnvironmentHost({
    store,
    profileId: PROFILE,
    clock,
    random: createRandom(11),
    timeZone: "UTC",
    t,
    scheduler,
    lookHost,
    initial: { environment: opts.environment ?? [], studyBlocks: opts.studyBlocks ?? [] },
    notify,
    dismiss: (id) => void dismissed.push(id),
    ...(opts.uses ? { uses: opts.uses } : {}),
    ...(opts.installed ? { installed: opts.installed } : {}),
  });
  return {
    host,
    lookHost,
    store,
    notes,
    dismissed,
    setNow: (iso) => {
      ms = new Date(iso).getTime();
    },
    tick: () => tickFn(),
  };
}
