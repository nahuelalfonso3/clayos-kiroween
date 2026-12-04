import type { Specimen } from "../../core/evolution/types";
import type { Translator } from "../../i18n/translate";
import type { LabModel, LabNode } from "./lab-model";

const NODE_W = 224;
const NODE_H = 72;
const GAP_X = 72;
const GAP_Y = 24;
const LABEL_H = 40;

export interface FamilyTreeProps {
  t: Translator;
  tree: LabModel["tree"];
  hypothesis?: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const NODE_STYLE: Record<Specimen["status"], string> = {
  alive: "border-2 border-ink bg-surface text-ink",
  "on trial": "border-2 border-accent bg-accent-soft text-ink",
  fossil: "border border-dashed border-fossil bg-ground text-muted",
  extinct: "border border-dashed border-fossil bg-ground text-muted",
};

const SWATCH_STYLE: Record<"alive" | "on trial" | "fossil", string> = {
  alive: "border-2 border-ink bg-surface",
  "on trial": "border-2 border-accent bg-accent-soft",
  fossil: "border border-dashed border-fossil bg-ground",
};

function x(column: number): number {
  return column * (NODE_W + GAP_X);
}
function y(row: number): number {
  return LABEL_H + row * (NODE_H + GAP_Y);
}

/** The Family_Tree: one button per Specimen, edges drawn from each parent (Requirements 17.1 to 17.4). */
export function FamilyTree({ t, tree, hypothesis, selectedId, onSelect }: FamilyTreeProps) {
  const byId = new Map<string, LabNode>(tree.nodes.map((n) => [n.id, n]));
  const width = Math.max(1, tree.columns) * NODE_W + Math.max(0, tree.columns - 1) * GAP_X;
  const height = LABEL_H + Math.max(1, tree.rows) * NODE_H + Math.max(0, tree.rows - 1) * GAP_Y;
  const first = tree.nodes.find((n) => n.column === 0 && n.row === 0);

  return (
    <section aria-label={t("lab.title")} className="flex min-w-0 max-w-full flex-col gap-4">
      <div
        role="group"
        aria-label={t("lab.title")}
        tabIndex={0}
        className="max-w-full min-w-0 overflow-x-auto overflow-y-hidden rounded-[4px] pb-2 focus-visible:outline-2 focus-visible:outline-accent"
      >
        <div className="relative" style={{ width, height }}>
          <svg aria-hidden="true" width={width} height={height} className="absolute inset-0 text-muted">
            <defs>
              <marker id="lab-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto">
                <path d="M0 0 L8 4 L0 8 z" fill="currentColor" />
              </marker>
            </defs>
            {tree.edges.map((edge) => {
              const from = byId.get(edge.from);
              const to = byId.get(edge.to);
              if (!from || !to) return null;
              const x1 = x(from.column) + NODE_W;
              const y1 = y(from.row) + NODE_H / 2;
              const x2 = x(to.column);
              const y2 = y(to.row) + NODE_H / 2;
              const mid = x1 + GAP_X / 2;
              const isFossil = to.status === "fossil" || to.status === "extinct";
              return (
                <path
                  key={`${edge.from}->${edge.to}`}
                  d={`M${x1} ${y1} H${mid} V${y2} H${x2}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  strokeDasharray={isFossil ? "6 4" : undefined}
                  markerEnd="url(#lab-arrow)"
                />
              );
            })}
          </svg>
          {first && hypothesis ? (
            <p
              className="absolute m-0 flex items-baseline gap-2 truncate text-muted"
              style={{ left: x(first.column), top: y(first.row) - LABEL_H + 4, width: width - x(first.column) }}
              title={hypothesis}
            >
              <span className="shrink-0 font-display text-[26px] italic">{t("lab.i-think")}</span>
              <span className="truncate font-ui text-[0.8125rem]">{hypothesis}</span>
            </p>
          ) : null}
          {tree.nodes.map((node) => (
            <button
              key={node.id}
              type="button"
              data-testid={`tree-node-${node.id}`}
              data-status={node.status}
              aria-pressed={node.id === selectedId}
              aria-label={`${node.title}. ${node.line}`}
              onClick={() => onSelect(node.id)}
              className={`absolute flex min-h-(--clay-target) cursor-pointer flex-col justify-center gap-1 rounded-[4px] px-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${NODE_STYLE[node.status]} ${node.id === selectedId ? "shadow-(--clay-shadow-window)" : ""}`}
              style={{ left: x(node.column), top: y(node.row), width: NODE_W, height: NODE_H }}
            >
              <span className="font-ui text-[0.9375rem] font-semibold">{node.title}</span>
              <span className="font-mono text-[0.75rem]">{node.line}</span>
            </button>
          ))}
        </div>
      </div>
      <ul className="flex flex-wrap gap-4 font-ui text-[0.8125rem] text-muted" aria-label={t("lab.legend")}>
        {(
          [
            ["alive", t("lab.legend.alive")],
            ["on trial", t("lab.legend.on-trial")],
            ["fossil", t("lab.legend.fossil")],
          ] as const
        ).map(([status, label]) => (
          <li key={status} className="flex items-center gap-2">
            <span aria-hidden="true" className={`h-4 w-7 rounded-[4px] ${SWATCH_STYLE[status]}`} />
            {label}
          </li>
        ))}
      </ul>
    </section>
  );
}
