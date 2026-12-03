import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type { Clock } from "../../core/time/clock";
import type { Random } from "../../core/time/random";
import type { FitnessMode } from "../../core/evolution/types";
import type { DataStore } from "../../core/store/types";
import { useI18n } from "../i18n/I18nProvider";
import type { EndCondition, KitEvent, WriteOutcome, WriteRequest } from "../../kit/types";
import {
  ended as endedBinding,
  endMatches,
  initialBinding,
  readRejected,
  readSettled,
  retryRequested,
  writeRejected,
  type BlockBinding,
} from "./block-binding";
import { animateBlockIn, BLOCK_STAGGER_MS, currentMotionDurationMs } from "../motion/motion";
import type { ShellNotification } from "../notifications/notifications";
import { PieceBlock } from "../pieces/PieceBlock";
import { usePieceStore } from "../pieces/use-piece-store";
import { resolveBlocks, STILL_FORMING_KEY, type ResolvedBlock } from "./render-genome";

/** One Kit_Event on its way to the sink, with where and when it happened (Requirement 20.11). */
export type SinkEvent = KitEvent & { genomeId: string; blockId: string; at: Date };

export interface GenomeRendererProps {
  /** Parsed with parseAppGenome; invalid input draws the "still forming" line (Requirement 20.13). */
  input: unknown;
  /** App-facing face only. */
  store: DataStore;
  profileId: string;
  clock: Clock;
  random: Random;
  sink: (event: SinkEvent) => void;
  /** Focused (default): an app that can end ends. Free: blocks stay ready (Requirements 12.4, 12.5). */
  mode?: FitnessMode;
  /** Where "A written piece was removed" and its Undo go. */
  notify?: (notification: ShellNotification) => void;
  /** False while the window is minimized or hidden; pieces that tick pause (Requirement 6.5). Default true. */
  visible?: boolean;
}


/** A scroll gesture ends after this long with no movement (Requirement 20.12). */
const SCROLL_IDLE_MS = 300;

interface BlockHostProps {
  resolved: ResolvedBlock;
  genomeId: string;
  store: DataStore;
  profileId: string;
  clock: Clock;
  random: Random;
  sink: (event: SinkEvent) => void;
  notify?: (notification: ShellNotification) => void;
  visible: boolean;
  ended: boolean;
  endMessage: string | undefined;
  onReportEnd: (condition: EndCondition) => void;
  /** Position among the blocks entering together; undefined when the block is not new. */
  enterIndex: number | undefined;
}

/** One block: owns its read, its subscription and its error state. Keyed by block id, so it stays mounted while a genome streams in. */
function BlockHost(props: BlockHostProps): ReactElement {
  const { t, locale } = useI18n();
  const clockLocale = locale("clock");
  const { resolved, genomeId, store, profileId, clock, random, ended, endMessage, onReportEnd, enterIndex } = props;
  const block = resolved.block;
  const reads = block.reads;
  const writes = block.writes;

  const [binding, setBinding] = useState<BlockBinding>(() => initialBinding(block));
  const bindingRef = useRef(binding);
  bindingRef.current = binding;
  const sinkRef = useRef(props.sink);
  sinkRef.current = props.sink;
  const clockRef = useRef(clock);
  clockRef.current = clock;
  const alive = useRef(true);
  const rootRef = useRef<HTMLDivElement>(null);
  const enterIndexRef = useRef(enterIndex);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // New blocks fade in 40 ms after the previous new block; mounted blocks never re-animate.
  useLayoutEffect(() => {
    const index = enterIndexRef.current;
    if (index === undefined || !rootRef.current) return;
    animateBlockIn(rootRef.current, currentMotionDurationMs(), index * BLOCK_STAGGER_MS);
  }, []);
  const load = useCallback((): void => {
    if (reads === undefined) return;
    store.read(profileId, reads).then(
      (records) => {
        if (alive.current) setBinding((b) => readSettled(b, records));
      },
      () => {
        if (alive.current) setBinding((b) => readRejected(b));
      },
    );
  }, [store, profileId, reads]);

  // Subscribe, read once, and unsubscribe on unmount (Requirements 20.2, 20.3, 20.4).
  useEffect(() => {
    if (reads === undefined) return;
    const unsubscribe = store.subscribe(profileId, reads, () => load());
    load();
    return unsubscribe;
  }, [store, profileId, reads, load]);

  const write = useCallback(
    async (req: WriteRequest): Promise<WriteOutcome> => {
      if (writes === undefined) return { ok: false };
      try {
        if (req.op === "put") await store.put(profileId, writes, req.record);
        else await store.remove(profileId, writes, req.id);
        return { ok: true };
      } catch {
        if (alive.current) setBinding((b) => writeRejected(b, req));
        return { ok: false };
      }
    },
    [store, profileId, writes],
  );

  const retry = useCallback((): void => {
    const { binding: next, operation } = retryRequested(bindingRef.current);
    if (operation === null) return;
    setBinding(next);
    if (operation.kind === "read") load();
    else void write(operation.request);
  }, [load, write]);

  const emit = useCallback(
    (event: KitEvent): void => {
      sinkRef.current({ ...event, genomeId, blockId: block.id, at: clockRef.current.now() });
    },
    [genomeId, block.id],
  );

  const reportEnd = useCallback((condition: EndCondition): void => onReportEnd(condition), [onReportEnd]);

  const rawTitle = (block.props as Record<string, unknown>)["title"];
  const blockTitle = typeof rawTitle === "string" ? rawTitle.trim() : "";
  const shown = ended ? endedBinding(binding) : binding;

  return (
    <div ref={rootRef} data-block-id={block.id}>
      {blockTitle !== "" && resolved.kind !== "custom" ? (
        <h2 data-block-title="true" className="mb-2 font-display text-lg text-ink">
          {blockTitle}
        </h2>
      ) : null}
      {resolved.kind === "custom" ? (
        <p style={{ color: "var(--clay-color-muted)" }}>{t(resolved.messageKey)}</p>
      ) : resolved.kind === "piece-frame" ? (
        <PieceBlock
          block={resolved.block}
          piece={resolved.piece}
          store={store}
          profileId={profileId}
          emit={emit}
          notify={props.notify}
        />
      ) : (
        <resolved.Component
          block={block}
          records={shown.records}
          state={shown.state}
          endMessage={endMessage}
          clock={clock}
          random={random}
          t={t}
          visible={props.visible}
          locale={clockLocale}
          emit={emit}
          write={write}
          reportEnd={reportEnd}
          retry={retry}
        />
      )}
    </div>
  );
}

/** Binds a genome to the store and draws it with the kit (Requirements 20, 21). */
export function GenomeRenderer(props: GenomeRendererProps): ReactElement {
  const { t } = useI18n();
  const { input, store, profileId, clock, random, sink, mode = "focused", visible = true } = props;
  // Only a genome with a `custom` block needs the Piece_Store.
  const hasCustom = useMemo(() => {
    const blocks = (input as { blocks?: unknown } | null)?.blocks;
    return Array.isArray(blocks) && blocks.some((b) => (b as { type?: unknown } | null)?.type === "custom");
  }, [input]);
  const pieces = usePieceStore(store, profileId, hasCustom);
  const resolved = useMemo(() => resolveBlocks(input, pieces), [input, pieces]);
  const genome = resolved.kind === "ready" ? resolved.genome : null;
  const genomeId = genome?.id ?? "";
  const endWhen = genome?.end?.when;
  const [reached, setReached] = useState(false);
  const isEnded = reached && mode === "focused";

  // Blocks already shown; only blocks outside it fade in (Requirement 21).
  const knownIds = useRef<Set<string>>(new Set());
  const enteringIds = new Map<string, number>();
  if (knownIds.current.size > 0) {
    for (const r of resolved.blocks) if (!knownIds.current.has(r.block.id)) enteringIds.set(r.block.id, enteringIds.size);
  }
  useEffect(() => {
    for (const r of resolved.blocks) knownIds.current.add(r.block.id);
  });

  // A different genome starts a new app run: it is not ended yet.
  useEffect(() => {
    setReached(false);
  }, [genomeId]);

  const onReportEnd = useCallback(
    (condition: EndCondition): void => {
      if (endMatches(endWhen, condition)) setReached(true);
    },
    [endWhen],
  );

  // One `step` per scroll gesture of the body (Requirement 20.12).
  const firstBlockId = resolved.blocks[0]?.block.id;
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sinkRef = useRef(sink);
  sinkRef.current = sink;
  const clockRef = useRef(clock);
  clockRef.current = clock;
  const onScroll = useCallback((): void => {
    if (scrollTimer.current !== null) clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => {
      scrollTimer.current = null;
      if (firstBlockId === undefined) return;
      sinkRef.current({ type: "step", genomeId, blockId: firstBlockId, at: clockRef.current.now() });
    }, SCROLL_IDLE_MS);
  }, [genomeId, firstBlockId]);
  useEffect(
    () => () => {
      if (scrollTimer.current !== null) clearTimeout(scrollTimer.current);
    },
    [],
  );

  if (resolved.kind === "forming" || genome === null) {
    return (
      <div data-genome-renderer="forming">
        <p style={{ color: "var(--clay-color-muted)" }}>{t(STILL_FORMING_KEY)}</p>
      </div>
    );
  }

  return (
    <div data-genome-renderer="ready" style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
      <div
        data-genome-body
        onScroll={onScroll}
        className="flex flex-col gap-4"
        style={{ overflowY: "auto", flex: "1 1 auto" }}
      >
        {resolved.blocks.map((r) => (
          <BlockHost
            key={r.block.id}
            resolved={r}
            genomeId={genome.id}
            store={store}
            profileId={profileId}
            clock={clock}
            random={random}
            sink={sink}
            notify={props.notify}
            visible={visible}
            ended={isEnded}
            endMessage={genome.end?.message}
            onReportEnd={onReportEnd}
            enterIndex={enteringIds.get(r.block.id)}
          />
        ))}
        {isEnded && genome.end !== undefined ? <p role="status">{genome.end.message}</p> : null}
      </div>
    </div>
  );
}
