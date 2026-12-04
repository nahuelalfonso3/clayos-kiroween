import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import type { KitPieceComponent, KitPieceProps, KitRecord } from "../types";
import {
  EmptyState,
  ErrorState,
  FindField,
  Icon,
  Skeleton,
  localDayKey,
  parseRecordInstant,
  readChoice,
  readString,
  readStringArray,
  useTask,
} from "../shared";

/** Minimum ready height, shared by the loading skeleton and the empty and error states. */
const MIN_HEIGHT = 160;
const FIND_THRESHOLD = 8;
const UNDO_MS = 10_000;

/** App_Content as plain text. */
function display(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  return JSON.stringify(value) ?? "";
}

function shownFields(
  record: KitRecord,
  fields: readonly string[],
): readonly [string, string] {
  const keys =
    fields.length > 0
      ? fields
      : Object.keys(record).filter((key) => key !== "id" && key !== "at");
  return [display(record[keys[0] ?? ""]), display(record[keys[1] ?? ""])];
}

interface Group {
  readonly key: string;
  readonly heading: string;
  readonly rows: readonly KitRecord[];
}

/** "Wed 14 Jan" for a local day key, or "Today" / "Yesterday" relative to `now`. */
function dayHeading(key: string, now: Date, t: KitPieceProps["t"]): string {
  if (key === localDayKey(now)) return t("kit.list.today");
  const yesterday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1,
  );
  if (key === localDayKey(yesterday)) return t("kit.list.yesterday");
  const [y, m, d] = key.split("-").map(Number);
  if (!y || !m || !d) return key;
  const parts = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).formatToParts(new Date(y, m - 1, d));
  const part = (type: string): string =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${part("weekday")} ${part("day")} ${part("month")}`;
}
function groupRecords(
  records: readonly KitRecord[],
  groupBy: string,
  t: KitPieceProps["t"],
  now: Date,
): readonly Group[] {
  if (groupBy === "") return [{ key: "", heading: "", rows: records }];
  const map = new Map<string, KitRecord[]>();
  for (const record of records) {
    let key: string;
    if (groupBy === "day") {
      const at = parseRecordInstant(record);
      key = at ? localDayKey(at) : "";
    } else {
      key = display(record[groupBy]);
    }
    const bucket = map.get(key);
    if (bucket) bucket.push(record);
    else map.set(key, [record]);
  }
  const keys = [...map.keys()];
  if (groupBy === "day") {
    // Newest day first (ISO keys sort lexically); undated rows last.
    keys.sort((a, b) =>
      a === "" ? 1 : b === "" ? -1 : a < b ? 1 : a > b ? -1 : 0,
    );
  }
  const missing =
    groupBy === "day" ? t("kit.list.undated") : t("kit.list.ungrouped");
  return keys.map((key) => ({
    key,
    heading:
      key === "" ? missing : groupBy === "day" ? dayHeading(key, now, t) : key,
    rows: map.get(key) ?? [],
  }));
}

interface Pending {
  readonly record: KitRecord;
  readonly label: string;
  readonly timer: ReturnType<typeof setTimeout>;
}

export const List: KitPieceComponent = ({
  block,
  records,
  state,
  endMessage,
  clock,
  t,
  emit,
  write,
  retry,
}): ReactElement => {
  const task = useTask(emit);
  const fields = readStringArray(block.props, "fields", []);
  const groupBy = readString(block.props, "groupBy", "");
  const style = readChoice<string>(block.props, "style", ["checklist", "compact", "timeline"], "default");
  const removable = block.reads !== undefined && block.writes === block.reads;

  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<readonly Pending[]>([]);
  const pendingRef = useRef<readonly Pending[]>([]);
  pendingRef.current = pending;

  useEffect(
    () => () => {
      for (const item of pendingRef.current) clearTimeout(item.timer);
    },
    [],
  );

  const drop = useCallback((id: string) => {
    setPending((list) => list.filter((item) => item.record.id !== id));
  }, []);

  const remove = (record: KitRecord, label: string): void => {
    task.step();
    const timer = setTimeout(() => drop(record.id), UNDO_MS);
    setPending((list) => [
      ...list.filter((item) => item.record.id !== record.id),
      { record, label, timer },
    ]);
    void write({ op: "remove", id: record.id }).then((outcome) => {
      if (!outcome.ok) {
        clearTimeout(timer);
        drop(record.id);
      }
    });
  };

  const undo = (item: Pending): void => {
    task.step();
    clearTimeout(item.timer);
    drop(item.record.id);
    void write({ op: "put", record: item.record });
    emit({ type: "undo" });
  };

  const showFind = records.length > FIND_THRESHOLD;
  const needle = query.trim().toLowerCase();
  const visible = useMemo(() => {
    if (!showFind || needle === "") return records;
    return records.filter((record) =>
      shownFields(record, fields).some((value) =>
        value.toLowerCase().includes(needle),
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [records, showFind, needle, fields.join("\u0000")]);
  const groups = useMemo(
    () => groupRecords(visible, groupBy, t, clock.now()),
    [visible, groupBy, t, clock],
  );

  if (state === "loading")
    return <Skeleton minHeight={MIN_HEIGHT} label={t("kit.loading")} />;
  if (state === "error")
    return <ErrorState t={t} retry={retry} minHeight={MIN_HEIGHT} />;
  if (state === "ended") {
    return <EmptyState message={endMessage ?? ""} minHeight={MIN_HEIGHT} />;
  }
  if (records.length === 0)
    return <EmptyState message={t("kit.empty.list")} minHeight={MIN_HEIGHT} />;

  return (
    <div className="flex flex-col gap-3" style={{ minHeight: MIN_HEIGHT }}>
      {showFind ? (
        <FindField
          t={t}
          emit={emit}
          onQuery={setQuery}
          onInteract={task.begin}
        />
      ) : null}
      {visible.length === 0 ? (
        <p className="text-sm text-muted">{t("kit.list.no-matches")}</p>
      ) : (
        groups.map((group) => (
          <section key={group.key} className="flex flex-col">
            {groupBy !== "" ? (
              <h3 className="py-1 font-mono text-xs uppercase tracking-wide text-muted">
                {group.heading}
              </h3>
            ) : null}
            <ul
              data-list-style={style}
              className={style === "timeline" ? "ml-2 flex flex-col border-l-2 border-border" : "flex flex-col"}
            >
              {group.rows.map((record) => {
                const [label, value] = shownFields(record, fields);
                return (
                  <li
                    key={record.id}
                    className={
                      style === "compact"
                        ? "flex min-h-(--clay-target) items-center gap-2 border-b border-border py-0.5 text-xs"
                        : style === "timeline"
                          ? "relative flex min-h-(--clay-target) items-center gap-3 py-1 pl-4"
                          : "flex min-h-(--clay-target) items-center gap-3 border-b border-border py-1"
                    }
                  >
                    {style === "timeline" ? (
                      <span
                        aria-hidden="true"
                        data-timeline-dot="true"
                        className="absolute -left-[7px] h-3 w-3 rounded-full border-2 border-surface bg-accent"
                      />
                    ) : null}
                    {style === "checklist" ? (
                      <span aria-hidden="true" data-checklist-mark="true" className="text-muted">
                        <Icon name="check" size={16} />
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1 truncate text-sm text-ink">
                      {label}
                    </span>
                    <span className="font-mono text-sm text-ink text-right">
                      {value}
                    </span>
                    {removable ? (
                      <button
                        type="button"
                        aria-label={`${t("kit.remove")}: ${label}`}
                        onClick={() => remove(record, label)}
                        className="inline-flex min-h-(--clay-target) min-w-11 items-center justify-center rounded-control text-muted"
                      >
                        <Icon name="x" size={16} />
                      </button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
      {pending.map((item) => (
        <div
          key={item.record.id}
          role="status"
          className="flex items-center justify-between gap-3 rounded-control bg-field px-3 min-h-(--clay-target)"
        >
          <span className="min-w-0 truncate text-sm text-muted">
            {t("kit.list.removed", { label: item.label })}
          </span>
          <button
            type="button"
            onClick={() => undo(item)}
            className="inline-flex min-h-(--clay-target) items-center gap-2 rounded-control px-2 text-sm text-ink"
          >
            <Icon name="undo" size={16} />
            {t("kit.undo")}
          </button>
        </div>
      ))}
    </div>
  );
};
