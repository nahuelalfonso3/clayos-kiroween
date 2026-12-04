import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type { Block } from "../../core/genome";
import type { Piece } from "../../core/pieces";
import type { DataStore, StoreRecord } from "../../core/store/types";
import type { KitEvent } from "../../kit/types";
import { useI18n } from "../i18n/I18nProvider";
import type { ShellNotification } from "../notifications/notifications";
import { buildPieceFrame, pieceFrameProps } from "./piece-frame";
import {
  INITIAL_PIECE_HOST_STATE,
  pieceHostStep,
  type PieceHostContext,
  type PieceHostEffect,
  type PieceHostEvent,
  type PieceHostState,
} from "./piece-host";
import { PIECES_COLLECTION } from "./use-piece-store";

/** Height (px) the frame holds until its bootstrap reports `ready`. */
export const PIECE_MIN_HEIGHT = 160;

export interface PieceBlockProps {
  block: Block & { type: "custom" };
  piece: Piece;
  store: DataStore;
  profileId: string;
  /** The same Fitness sink path as the kit pieces. */
  emit: (event: KitEvent) => void;
  notify?: (notification: ShellNotification) => void;
}

/** The `--clay-*` variables currently on the root, so the frame matches the theme. */
function currentTheme(): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof document === "undefined") return out;
  const style = document.documentElement.style;
  for (let i = 0; i < style.length; i++) {
    const name = style.item(i);
    if (name.startsWith("--clay-")) out[name] = style.getPropertyValue(name).trim();
  }
  return out;
}

/** Renders a custom block in its Piece_Frame and executes the host's effects (Requirements 9.2, 9.3, 9.6 to 9.8). */
export function PieceBlock(props: PieceBlockProps): ReactElement {
  const { block, piece, store, profileId } = props;
  const { t, lang } = useI18n();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [gone, setGone] = useState(false);

  const stateRef = useRef<PieceHostState>(INITIAL_PIECE_HOST_STATE);
  const propsRef = useRef(props);
  propsRef.current = props;
  const tRef = useRef(t);
  tRef.current = t;

  const writesSchema = useMemo(
    () => (block.writes === undefined ? null : (store.listCollections(profileId).find((c) => c.name === block.writes) ?? null)),
    [store, profileId, block.writes],
  );
  const ctx = useMemo<PieceHostContext>(() => ({ block, writesSchema }), [block, writesSchema]);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  const spec = useMemo(() => {
    try {
      return buildPieceFrame(piece, currentTheme(), lang);
    } catch {
      return null;
    }
  }, [piece, lang]);

  const removePiece = useCallback(
    async (notice: "removed" | "navigated"): Promise<void> => {
      const { store: s, profileId: p, notify } = propsRef.current;
      const record: StoreRecord = { ...piece };
      setGone(true);
      try {
        await s.remove(p, PIECES_COLLECTION, piece.id);
      } catch {
        return;
      }
      if (notify === undefined) return;
      const tt = tRef.current;
      if (notice === "navigated") {
        notify({ id: `piece-navigated-${piece.id}`, title: tt("piece.navigated.title"), reason: tt("piece.navigated.reason") });
        return;
      }
      notify({
        id: `piece-removed-${piece.id}`,
        title: tt("piece.removed.title"),
        reason: tt("piece.removed.reason"),
        undo: () => {
          void propsRef.current.store.put(propsRef.current.profileId, PIECES_COLLECTION, record).catch(() => {});
        },
      });
    },
    [piece],
  );

  const run = useCallback(
    (effects: readonly PieceHostEffect[]): void => {
      const { store: s, profileId: p, emit } = propsRef.current;
      for (const effect of effects) {
        switch (effect.kind) {
          case "post":
            iframeRef.current?.contentWindow?.postMessage(effect.message, "*");
            break;
          case "put":
            void s.put(p, effect.collection, effect.record).catch(() => {});
            break;
          case "remove":
            void s.remove(p, effect.collection, effect.id).catch(() => {});
            break;
          case "emit":
            emit({ type: effect.event });
            break;
          case "resize":
            setHeight(effect.height);
            break;
          case "teardown":
            void removePiece("navigated");
            break;
        }
      }
    },
    [removePiece],
  );

  const dispatch = useCallback(
    (event: PieceHostEvent): void => {
      const result = pieceHostStep(stateRef.current, event, ctxRef.current);
      stateRef.current = result.state;
      run(result.effects);
    },
    [run],
  );

  // Messages count only from this frame (Requirement 9.4).
  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      const frame = iframeRef.current;
      dispatch({ kind: "message", fromFrame: frame !== null && event.source === frame.contentWindow, data: event.data });
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [dispatch]);

  // The only thing the host sends from the store is the block's `reads` Collection (Requirement 9.7).
  const reads = block.reads;
  useEffect(() => {
    if (reads === undefined) return;
    let alive = true;
    const load = (): void => {
      store.read(profileId, reads).then(
        (records) => {
          if (alive) dispatch({ kind: "readsChanged", records });
        },
        () => {},
      );
    };
    const unsubscribe = store.subscribe(profileId, reads, load);
    load();
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [store, profileId, reads, dispatch]);

  if (gone || spec === null) {
    return <p style={{ color: "var(--clay-color-muted)" }}>{t("block.custom.growing")}</p>;
  }

  return (
    <div data-piece-block={piece.id} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.75rem]" style={{ color: "var(--clay-color-muted)", fontFamily: "var(--clay-font-mono)" }}>
          {piece.name}
        </span>
        <button
          type="button"
          onClick={() => void removePiece("removed")}
          className="text-[0.8125rem]"
          style={{
            minHeight: 44,
            minWidth: 44,
            padding: "0 12px",
            color: "var(--clay-color-ink)",
            background: "transparent",
            border: "1px solid var(--clay-color-border)",
            borderRadius: 10,
          }}
        >
          {t("piece.remove")}
        </button>
      </div>
      <iframe
        ref={iframeRef}
        {...pieceFrameProps(spec)}
        onLoad={() => dispatch({ kind: "load" })}
        style={{
          width: "100%",
          border: 0,
          display: "block",
          height: height ?? PIECE_MIN_HEIGHT,
          minHeight: height === null ? PIECE_MIN_HEIGHT : undefined,
        }}
      />
    </div>
  );
}
