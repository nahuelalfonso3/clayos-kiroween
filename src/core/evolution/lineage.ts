import type { Specimen } from "./types";

/**
 * Lineage_Graph: nodes are genome ids, edges go from each parent to its child.
 * A node has 0, 1 or 2 parents (Requirements 15.7). Pure; no clock, no random.
 */
export interface LineageNode {
  id: string;
  parents: readonly string[];
}

export interface LineageEdge {
  from: string;
  to: string;
}

export interface LineageGraph {
  nodes: readonly LineageNode[];
  edges: readonly LineageEdge[];
}

type LineageSource = Pick<Specimen, "id" | "genome">;

/** Parent ids of a specimen, without duplicates, in genome order. */
function parentIds(specimen: LineageSource): string[] {
  return [...new Set(specimen.genome.parents)];
}

export function lineageGraph(specimens: readonly LineageSource[]): LineageGraph {
  const nodes: LineageNode[] = [];
  const edges: LineageEdge[] = [];
  for (const s of specimens) {
    const parents = parentIds(s);
    nodes.push({ id: s.id, parents });
    for (const p of parents) edges.push({ from: p, to: s.id });
  }
  return { nodes, edges };
}

/** Parents of `id` in the graph; empty for an unknown id or a root. */
export function parentsOf(graph: LineageGraph, id: string): readonly string[] {
  return graph.nodes.find((n) => n.id === id)?.parents ?? [];
}

/** True when no node is its own ancestor (Kahn's algorithm over known nodes). */
export function isAcyclic(graph: LineageGraph): boolean {
  const known = new Set(graph.nodes.map((n) => n.id));
  const indegree = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const n of graph.nodes) indegree.set(n.id, 0);
  for (const e of graph.edges) {
    if (!known.has(e.from) || !known.has(e.to)) continue;
    indegree.set(e.to, (indegree.get(e.to) ?? 0) + 1);
    const list = children.get(e.from);
    if (list) list.push(e.to);
    else children.set(e.from, [e.to]);
  }
  const queue = [...indegree].filter(([, d]) => d === 0).map(([id]) => id);
  let seen = 0;
  while (queue.length > 0) {
    const id = queue.pop() as string;
    seen += 1;
    for (const child of children.get(id) ?? []) {
      const d = (indegree.get(child) ?? 0) - 1;
      indegree.set(child, d);
      if (d === 0) queue.push(child);
    }
  }
  return seen === graph.nodes.length;
}

/**
 * Version_Number for the next version of `species`: one more than the highest
 * `version` among its Specimens (Requirement 15.8), so `<species>-v<n>` never
 * repeats within a Profile. 1 when the species has no Specimen.
 */
export function nextVersion(specimens: readonly Pick<Specimen, "species" | "version">[], species: string): number {
  let highest = 0;
  for (const s of specimens) if (s.species === species && s.version > highest) highest = s.version;
  return highest + 1;
}

/**
 * Next Specimen_Number from the never-decreasing counter. It also stays above
 * every number already in use, so a stale counter can never reuse one.
 */
export function nextSpecimenNumber(counter: number, specimens: readonly Pick<Specimen, "number">[]): number {
  let highest = counter - 1;
  for (const s of specimens) if (s.number > highest) highest = s.number;
  return highest + 1;
}
