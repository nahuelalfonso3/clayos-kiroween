import type { SimulatedWeek } from "../../core/simulation/types";
import en from "../../i18n/en.json";
import { createTranslator, type Translator } from "../../i18n/translate";
import { animateNumber } from "../motion/motion";

/** Length of the play sweep (Requirement 13.4). */
export const PLAY_DURATION_SECONDS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface SliderController {
  /** Under Reduced_Motion the view changes with fades only (Requirement 13.12); play still advances. */
  readonly reducedMotion: boolean;
  instant(): Date;
  setInstant(at: Date): void;
  play(onFrame: (at: Date) => void): void;
  pause(): void;
  dayTicks(): { label: string; at: Date }[];
}

export interface SliderOptions {
  reducedMotion: boolean;
  /** Defaults to the English catalog. */
  t?: Translator;
}

/**
 * The Time_Slider's state: one instant inside the week, starting at its end (Requirement 13.13).
 * It changes nothing live; callers render a view from `instant()`.
 */
export function createSliderController(week: SimulatedWeek, opts: SliderOptions): SliderController {
  const t = opts.t ?? createTranslator(en);
  const startMs = new Date(week.start).getTime();
  const endMs = new Date(week.end).getTime();
  let current = endMs;
  let running: { stop: () => void } | null = null;
  let runId = 0;

  const clamp = (ms: number): number => Math.min(endMs, Math.max(startMs, ms));

  const pause = (): void => {
    running?.stop();
    running = null;
  };

  return {
    reducedMotion: opts.reducedMotion,
    instant: () => new Date(current),
    setInstant(at) {
      const ms = at.getTime();
      if (Number.isNaN(ms)) return;
      current = clamp(ms);
    },
    play(onFrame) {
      pause();
      const token = ++runId;
      let finished = false;
      // Playing from the end starts the week again; otherwise there would be nothing to sweep.
      if (current >= endMs) current = startMs;
      const handle = animateNumber(current, endMs, {
        durationSeconds: PLAY_DURATION_SECONDS,
        onUpdate: (value) => {
          current = clamp(value);
          onFrame(new Date(current));
        },
        onComplete: () => {
          finished = true;
          if (runId === token) running = null;
        },
      });
      // A tween that completed synchronously has already ended; do not keep its handle.
      if (!finished) running = handle;
    },
    pause,
    dayTicks() {
      return Array.from({ length: 7 }, (_, i) => ({
        label: t("slider.day", { n: i + 1 }),
        at: new Date(clamp(startMs + i * DAY_MS)),
      }));
    },
  };
}
