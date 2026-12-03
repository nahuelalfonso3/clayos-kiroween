import type { CSSProperties, ReactElement } from "react";
import { KIT_TYPES, type KitType } from "../core/genome/kit-types";
import { fixedClock } from "../core/time/clock";
import { createRandom } from "../core/time/random";
import { toCssVariables, type VisualGenome } from "../core/visual";
import type { Translator } from "../i18n/translate";
import { GALLERY_BLOCKS, GALLERY_END_MESSAGE, GALLERY_NOW_ISO, GALLERY_RECORDS, GALLERY_SEED } from "./fixtures";
import { KIT_PIECES } from "./index";
import type { PieceState } from "./types";

export const PIECE_STATES: readonly PieceState[] = ["ready", "empty", "loading", "error", "ended"];

const noop = (): void => undefined;
const write = (): Promise<{ readonly ok: true }> => Promise.resolve({ ok: true });

export interface GalleryCellProps {
  readonly type: KitType;
  readonly state: PieceState;
  /** The caller's translator (the gallery island gets it from `useI18n()`). */
  readonly t: Translator;
}

/** One kit piece in one state, with fixtures, a fixed Clock, a seeded Random and sinks that do nothing. */
export function GalleryCell({ type, state, t }: GalleryCellProps): ReactElement {
  const Piece = KIT_PIECES[type];
  const records = state === "ready" || state === "ended" ? GALLERY_RECORDS[type] : [];
  return (
    <Piece
      block={GALLERY_BLOCKS[type]}
      records={records}
      state={state}
      endMessage={GALLERY_END_MESSAGE}
      clock={fixedClock(new Date(GALLERY_NOW_ISO))}
      random={createRandom(GALLERY_SEED)}
      t={t}
      emit={noop}
      write={write}
      reportEnd={noop}
      retry={noop}
    />
  );
}

export interface GallerySectionProps {
  readonly genome: VisualGenome;
  readonly t: Translator;
}

/** Every kit piece in all five states, under this genome's CSS variables only. */
export function GallerySection({ genome, t }: GallerySectionProps): ReactElement {
  const style = toCssVariables(genome) as unknown as CSSProperties;
  return (
    <section
      data-genome={genome.id}
      style={style}
      className="bg-ground p-6 text-ink"
      aria-label={genome.name}
    >
      <h2 className="font-display text-2xl">{genome.name}</h2>
      {KIT_TYPES.map((type) => (
        <div key={type} className="mt-6">
          <h3 className="font-mono text-xs uppercase text-muted">{type}</h3>
          <div className="mt-2 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {PIECE_STATES.map((state) => (
              <div key={state} className="rounded-control border border-border bg-surface p-4">
                <p className="mb-2 font-mono text-xs uppercase text-muted">{state}</p>
                <GalleryCell type={type} state={state} t={t} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
