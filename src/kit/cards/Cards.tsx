import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type { KitPieceComponent, KitPieceProps, KitRecord } from "../types";
import {
  EmptyState,
  ErrorState,
  FindField,
  Icon,
  Skeleton,
  readBoolean,
  readChoice,
  readNumber,
  readString,
  readStringArray,
  useTask,
} from "../shared";

const DEFAULT_LIMIT = 7;
const DEFAULT_FIELDS: readonly string[] = ["title", "summary", "source"];
const MIN_HEIGHT = 160;

/** The URL as a string only when it is an http or https URL. */
function safeUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function text(value: unknown): string {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : typeof value === "object" ? JSON.stringify(value) : String(value);
}

function matches(record: KitRecord, query: string): boolean {
  const needle = query.toLowerCase();
  return Object.values(record).some((value) => text(value).toLowerCase().includes(needle));
}

export const Cards: KitPieceComponent = (props: KitPieceProps): ReactElement => {
  const { block, records, state, endMessage, t, emit, reportEnd, retry } = props;
  const limit = Math.max(1, Math.floor(readNumber(block.props, "limit", DEFAULT_LIMIT)));
  const fields = readStringArray(block.props, "fields", DEFAULT_FIELDS);
  const layout = readChoice(block.props, "layout", ["grid", "stack"], "stack");
  const accentField = readString(block.props, "accentField", "");
  const markAsRead = readBoolean(block.props, "markAsRead", false);
  const [titleField, ...otherFields] = fields.length > 0 ? fields : DEFAULT_FIELDS;

  const [query, setQuery] = useState("");
  const [read, setRead] = useState<ReadonlySet<string>>(() => new Set());
  const task = useTask(emit);

  const visible = useMemo(() => {
    const pool = query.trim() === "" ? records : records.filter((r) => matches(r, query.trim()));
    return pool.slice(0, limit);
  }, [records, query, limit]);

  const allRead = markAsRead && visible.length > 0 && visible.every((r) => read.has(r.id));
  const reported = useRef(false);
  const reportRef = useRef(reportEnd);
  reportRef.current = reportEnd;
  const finishRef = useRef(task.finish);
  finishRef.current = task.finish;

  useEffect(() => {
    if (!allRead) {
      reported.current = false;
      return;
    }
    if (reported.current) return;
    reported.current = true;
    reportRef.current("allRead");
    finishRef.current();
  }, [allRead]);

  if (state === "loading") {
    return <Skeleton minHeight={MIN_HEIGHT} rows={3} label={t("kit.loading")} />;
  }
  if (state === "error") {
    return <ErrorState t={t} retry={retry} minHeight={MIN_HEIGHT} />;
  }
  if (state === "ended") {
    return (
      <div className="rounded-control bg-field p-4" style={{ minHeight: MIN_HEIGHT }}>
        <p className="font-display text-xl text-ink">{endMessage ?? ""}</p>
      </div>
    );
  }
  if (state === "empty" || records.length === 0) {
    return <EmptyState message={t("kit.empty.cards")} minHeight={MIN_HEIGHT} />;
  }

  const markRead = (id: string): void => {
    task.step();
    setRead((prev) => new Set(prev).add(id));
  };

  return (
    <div className="flex flex-col gap-3">
      {records.length > limit ? <FindField t={t} emit={emit} onQuery={setQuery} onInteract={task.begin} /> : null}
      {visible.length === 0 ? (
        <EmptyState message={t("kit.empty.generic")} />
      ) : (
        <ul
          data-cards-layout={layout}
          className={layout === "grid" ? "grid gap-3" : "flex flex-col gap-3"}
          style={layout === "grid" ? { gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))" } : undefined}
        >
          {visible.map((record) => {
            const isRead = read.has(record.id);
            const url = safeUrl(record["url"]);
            const title = text(titleField && record[titleField]);
            const accentValue = accentField === "" ? "" : text(record[accentField]);
            return (
              <li
                key={record.id}
                data-read={isRead ? "true" : "false"}
                className={`flex flex-col gap-2 rounded-control border border-border bg-surface p-4 ${isRead ? "opacity-60" : ""}`}
              >
                {accentValue !== "" ? (
                  <span
                    data-accent-field={accentField}
                    className="self-start rounded-control bg-accent-soft px-2 py-1 font-mono text-xs text-ink"
                  >
                    {accentValue}
                  </span>
                ) : null}
                <h3 className="text-base font-medium text-ink">
                  {url ? (
                    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-(--clay-target) items-center underline">
                      {title}
                    </a>
                  ) : (
                    title
                  )}
                </h3>
                {otherFields.map((field) => {
                  const value = text(record[field]);
                  return value === "" ? null : (
                    <p key={field} className="text-sm text-muted">
                      {value}
                    </p>
                  );
                })}
                {markAsRead ? (
                  <button
                    type="button"
                    disabled={isRead}
                    aria-pressed={isRead}
                    onClick={() => markRead(record.id)}
                    className="inline-flex items-center gap-2 self-start rounded-control border border-border bg-surface px-3 text-sm text-ink min-h-(--clay-target)"
                  >
                    <Icon name="check" size={16} />
                    {isRead ? t("kit.read") : t("kit.mark-as-read")}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
