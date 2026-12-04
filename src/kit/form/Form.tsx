import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import type { KitPieceComponent, KitRecord } from "../types";
import { EmptyState, ErrorState, Icon, Skeleton, readString, useKeystrokeBurst, useTask } from "../shared";
import { parseFreeText } from "./free-text";

const MIN_HEIGHT = 160;
const UNDO_MS = 10_000;

interface FieldSpec {
  readonly name: string;
  readonly kind: string;
  readonly placeholder: string;
}

/** Reads the `fields` prop defensively: entries without a usable name are dropped. */
function readFields(props: unknown): readonly FieldSpec[] {
  if (typeof props !== "object" || props === null) return [];
  const raw = (props as Record<string, unknown>)["fields"];
  if (!Array.isArray(raw)) return [];
  const specs: FieldSpec[] = [];
  for (const entry of raw as readonly unknown[]) {
    if (typeof entry !== "object" || entry === null) continue;
    const item = entry as Record<string, unknown>;
    const name = item["name"];
    if (typeof name !== "string" || name === "" || specs.some((spec) => spec.name === name)) continue;
    const kind = item["kind"];
    const placeholder = item["placeholder"];
    specs.push({
      name,
      kind: typeof kind === "string" ? kind : "text",
      placeholder: typeof placeholder === "string" ? placeholder : "",
    });
  }
  return specs;
}

function parseNumber(text: string): number | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  const value = Number(trimmed.replace(",", "."));
  return Number.isFinite(value) ? value : undefined;
}

interface Saved {
  readonly id: string;
  readonly timer: ReturnType<typeof setTimeout>;
}

export const Form: KitPieceComponent = ({
  block,
  state,
  endMessage,
  clock,
  random,
  t,
  emit,
  write,
  retry,
}): ReactElement => {
  const task = useTask(emit);
  const fields = readFields(block.props);
  const submitLabel = readString(block.props, "submitLabel", "").trim() || t("form.submit");
  const canWrite = block.writes !== undefined;

  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set());
  const [saved, setSaved] = useState<Saved | null>(null);
  const savedRef = useRef<Saved | null>(null);
  savedRef.current = saved;
  const mounted = useRef(true);

  const keystroke = useKeystrokeBurst(() => emit({ type: "step" }));

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (savedRef.current) clearTimeout(savedRef.current.timer);
    };
  }, []);

  if (state === "loading") return <Skeleton minHeight={MIN_HEIGHT} label={t("kit.loading")} />;
  if (state === "error" || !canWrite) return <ErrorState t={t} retry={retry} minHeight={MIN_HEIGHT} />;
  if (state === "ended") return <EmptyState message={endMessage ?? ""} minHeight={MIN_HEIGHT} />;
  if (state === "empty" || fields.length === 0) {
    return <EmptyState message={t("kit.empty.form")} minHeight={MIN_HEIGHT} />;
  }

  const change = (name: string, value: string): void => {
    setValues((current) => ({ ...current, [name]: value }));
    if (invalid.has(name)) {
      setInvalid((current) => {
        const next = new Set(current);
        next.delete(name);
        return next;
      });
    }
    task.begin();
    keystroke();
  };

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    task.step();
    const texts = fields.map((field) => (values[field.name] ?? "").trim());
    if (texts.every((text) => text === "")) return;

    const bad = new Set<string>();
    const record: Record<string, unknown> = {
      id: `rec-${random.nextU32().toString(36)}${random.nextU32().toString(36)}`,
      at: clock.now().toISOString(),
    };
    fields.forEach((field, index) => {
      const text = texts[index] ?? "";
      if (field.kind === "number") {
        const value = parseNumber(text);
        if (value === undefined) bad.add(field.name);
        else record[field.name] = value;
      } else {
        record[field.name] = text;
      }
    });
    if (bad.size > 0) {
      setInvalid(bad);
      return;
    }
    setInvalid(new Set());
    fields.forEach((field, index) => {
      if (field.kind !== "free-text") return;
      const parsed = parseFreeText(texts[index] ?? "");
      record["label"] = parsed.label;
      if (parsed.amount !== undefined) record["amount"] = parsed.amount;
    });

    const toWrite = record as KitRecord;
    void write({ op: "put", record: toWrite }).then((outcome) => {
      if (!outcome.ok || !mounted.current) return;
      task.finish();
      setValues({});
      if (savedRef.current) clearTimeout(savedRef.current.timer);
      const timer = setTimeout(() => {
        if (mounted.current) setSaved(null);
      }, UNDO_MS);
      setSaved({ id: toWrite.id, timer });
    });
  };

  const undo = (item: Saved): void => {
    task.step();
    clearTimeout(item.timer);
    setSaved(null);
    void write({ op: "remove", id: item.id });
    emit({ type: "undo" });
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3" style={{ minHeight: MIN_HEIGHT }}>
      {fields.map((field) => {
        const messageId = `form-${block.id}-${field.name}-msg`;
        const hasError = invalid.has(field.name);
        return (
          <div key={field.name} className="flex flex-col gap-1">
            <input
              type="text"
              inputMode={field.kind === "number" ? "decimal" : undefined}
              name={field.name}
              value={values[field.name] ?? ""}
              placeholder={field.placeholder}
              aria-label={field.placeholder || field.name}
              aria-invalid={hasError}
              aria-describedby={hasError ? messageId : undefined}
              onChange={(event) => change(field.name, event.target.value)}
              className="min-h-(--clay-target) rounded-control border border-border bg-field px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent placeholder:text-muted"
            />
            {hasError ? (
              <p id={messageId} role="alert" className="text-xs text-accent">
                {t("form.number-invalid")}
              </p>
            ) : null}
          </div>
        );
      })}
      <button
        type="submit"
        className="inline-flex min-h-(--clay-target) items-center justify-center rounded-control bg-accent px-4 text-sm text-surface"
      >
        {submitLabel}
      </button>
      {saved ? (
        <div
          role="status"
          className="flex min-h-(--clay-target) items-center justify-between gap-3 rounded-control bg-field px-3"
        >
          <span className="text-sm text-muted">{t("form.saved")}</span>
          <button
            type="button"
            onClick={() => undo(saved)}
            className="inline-flex min-h-(--clay-target) items-center gap-2 rounded-control px-2 text-sm text-ink"
          >
            <Icon name="undo" size={16} />
            {t("form.undo")}
          </button>
        </div>
      ) : null}
    </form>
  );
};
