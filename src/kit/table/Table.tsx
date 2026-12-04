import { useMemo, useState, type ReactElement } from "react";
import type { KitPieceComponent, KitRecord } from "../types";
import {
  EmptyState,
  ErrorState,
  FindField,
  Skeleton,
  finiteNumber,
  readString,
  readStringArray,
  useTask,
} from "../shared";

const MIN_HEIGHT = 160;
const FIND_THRESHOLD = 8;

type SortDirection = "ascending" | "descending";
interface Sort {
  readonly column: string;
  readonly direction: SortDirection;
}

function SortArrow({ direction }: { readonly direction: SortDirection }): ReactElement {
  return (
    <svg
      width={14}
      height={14}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={direction === "ascending" ? "M12 19V5M5 12l7-7 7 7" : "M12 5v14M5 12l7 7 7-7"} />
    </svg>
  );
}

function cellText(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function compareValues(a: unknown, b: unknown): number {
  const na = finiteNumber(a);
  const nb = finiteNumber(b);
  if (na !== undefined && nb !== undefined) return na - nb;
  if (na !== undefined) return -1;
  if (nb !== undefined) return 1;
  return cellText(a).localeCompare(cellText(b));
}

function defaultColumns(records: readonly KitRecord[]): readonly string[] {
  const first = records[0];
  return first ? Object.keys(first).filter((key) => key !== "id") : [];
}

export const Table: KitPieceComponent = ({ block, records, state, endMessage, t, emit, retry }) => {
  const task = useTask(emit);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort | undefined>(undefined);

  const declared = readStringArray(block.props, "columns", []);
  const columns = declared.length > 0 ? declared : defaultColumns(records);
  const emptyMessage = readString(block.props, "empty", t("kit.empty.table"));

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered =
      records.length > FIND_THRESHOLD && needle !== ""
        ? records.filter((record) =>
            columns.some((column) => cellText(record[column]).toLowerCase().includes(needle)),
          )
        : records;
    if (!sort) return filtered;
    const sign = sort.direction === "ascending" ? 1 : -1;
    return filtered
      .map((record, index) => ({ record, index }))
      .sort((x, y) => sign * compareValues(x.record[sort.column], y.record[sort.column]) || x.index - y.index)
      .map((entry) => entry.record);
  }, [records, columns.join("\u0000"), query, sort]);

  if (state === "loading") return <Skeleton minHeight={MIN_HEIGHT} rows={4} label={t("kit.loading")} />;
  if (state === "error") return <ErrorState t={t} retry={retry} minHeight={MIN_HEIGHT} />;
  if (state === "empty" || (state !== "ended" && records.length === 0)) {
    return <EmptyState message={emptyMessage} minHeight={MIN_HEIGHT} />;
  }

  const press = (column: string): void => {
    task.step();
    setSort((current) =>
      current && current.column === column && current.direction === "ascending"
        ? { column, direction: "descending" }
        : { column, direction: "ascending" },
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {state === "ended" && endMessage ? (
        <p role="status" className="rounded-control bg-field p-3 text-sm text-muted">
          {endMessage}
        </p>
      ) : null}
      {records.length > FIND_THRESHOLD ? (
        <FindField t={t} emit={emit} onQuery={setQuery} onInteract={task.begin} />
      ) : null}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm text-ink">
          <thead>
            <tr>
              {columns.map((column) => {
                const active = sort?.column === column ? sort.direction : undefined;
                return (
                  <th
                    key={column}
                    scope="col"
                    aria-sort={active ?? "none"}
                    className="border-b border-border p-0 text-left font-mono text-xs uppercase text-muted"
                  >
                    <button
                      type="button"
                      onClick={() => press(column)}
                      className="flex w-full items-center gap-1 px-3 text-left min-h-(--clay-target)"
                    >
                      <span>{column}</span>
                      {active ? <SortArrow direction={active} /> : null}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((record) => (
              <tr key={record.id} className="border-b border-border">
                {columns.map((column) => {
                  const isNumber = finiteNumber(record[column]) !== undefined;
                  return (
                    <td
                      key={column}
                      className={isNumber ? "px-3 py-2 text-right font-mono tabular-nums" : "px-3 py-2 text-left"}
                    >
                      {cellText(record[column])}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
